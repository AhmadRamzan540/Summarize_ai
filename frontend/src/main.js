    (function () {
      "use strict";

      var MODEL_ID = "Xenova/bart-large-cnn";
      var LIB_URLS = [
        "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.web.min.js",
        "https://unpkg.com/@huggingface/transformers@3.8.1/dist/transformers.web.min.js",
        "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3"
      ];
      // The model files are loaded from Hugging Face, in the visitor's
      // browser, on first use. (An earlier probe failed because it built a
      // malformed URL — "huggingface.co//Xenova/…" with a double slash —
      // which answers HTTP 404; the URLs below use a single slash.)
      var MODEL_CONFIG_URL = "https://huggingface.co/" + MODEL_ID + "/resolve/main/config.json";
      var LOAD_ATTEMPTS = 4;
      var CHUNK_TOKENS = 900;
      var PRESETS = {
        short:  { min: 20, max: 60 },
        medium: { min: 50, max: 130 },
        long:   { min: 80, max: 200 }
      };

      var SAMPLE_PARAGRAPHS = [
        "In June 2017, a team of researchers at Google published a paper with a modest title and an immodest claim. \u201CAttention Is All You Need\u201D argued that the machinery the field relied on to process language \u2014 recurrence and convolutions \u2014 could be thrown away entirely, replaced by a single mechanism called attention. The architecture the paper introduced, the Transformer, has since become the foundation of nearly every major advance in artificial intelligence, from translation and summarization to today\u2019s large language models.",
        "To understand why the Transformer mattered, it helps to remember what came before it. For decades, sequence models such as recurrent neural networks read text the way a person reads a ticker tape: one word at a time, carrying a summary of everything seen so far in a fixed-size memory. This design had two deep problems. Training could not be parallelized, because each step depended on the one before it, and information from the start of a long document tended to fade before the model reached the end. Long-range dependencies \u2014 the connection between a pronoun and the noun it refers to thirty words earlier \u2014 were exactly what these models handled worst.",
        "Self-attention removes that bottleneck by letting every word look directly at every other word in the text. For each token, the model computes three vectors \u2014 a query, a key, and a value \u2014 and scores how strongly each token should attend to each of the others by comparing queries with keys. Those scores, scaled and passed through a softmax, decide how much of each value vector flows into the representation of the current word. Several attention heads run in parallel, each tracking a different kind of relationship \u2014 one might follow syntax, another might link names to the people they describe. Because there is no recurrence, the whole computation can run at once on modern hardware \u2014 and because every token is one step away from every other, distance stops being an obstacle.",
        "The original Transformer is an encoder\u2013decoder system. The encoder reads the input text and builds a rich representation of it; the decoder then generates the output one token at a time, attending both to what it has already produced and to the encoder\u2019s representation. Since attention itself has no sense of order, the model adds positional information to each token, so it can tell the first word of a sentence from the last. Stacked layers of attention and feed-forward networks, tied together with residual connections and normalization, turned out to be enough. Crucially, the design also scaled: given more data and computing power, Transformers kept improving in a way earlier architectures did not.",
        "That scalability triggered a wave of pretrained models. BERT showed that a Transformer encoder trained to fill in masked words could be adapted to almost any language task, and the GPT family showed that a decoder trained simply to predict the next word could generate fluent text. For summarization, one of the most influential descendants is BART, developed at Facebook AI. BART is trained as a denoising autoencoder: documents are deliberately corrupted \u2014 sentences shuffled, spans of text deleted or masked \u2014 and the model learns to reconstruct the original. Fine-tuned on the CNN/DailyMail news corpus, BART learned to compress long articles into short, faithful summaries, and it remains a standard reference point for the task.",
        "The architecture is not without limits. Self-attention compares every pair of tokens, so its cost grows quadratically with document length \u2014 which is why long texts are still often split into chunks before a model reads them. Transformers can also produce fluent statements that are not true, a failure mode known as hallucination. Researchers continue to work on efficient attention, longer context windows, and better grounding in sources. Even so, the core idea of the 2017 paper has proved remarkably durable: give a model a flexible way to decide what deserves its attention, and much of language \u2014 and increasingly images, audio, and code \u2014 falls into place."
      ];
      var SAMPLE_TEXT = SAMPLE_PARAGRAPHS.join("\n\n");

      /* ---------- element refs ---------- */
      function $(id) { return document.getElementById(id); }
      var inputEl = $("inputText"), countsEl = $("counts"),
          generateBtn = $("generateBtn"), sampleBtn = $("sampleBtn"), clearBtn = $("clearBtn"),
          statusLine = $("statusLine"), statusNote = $("statusNote"),
          progressTrack = $("progressTrack"), progressFill = $("progressFill"),
          errorBox = $("errorBox"), resultPanel = $("resultPanel"),
          summaryTextEl = $("summaryText"), resultEngine = $("resultEngine"),
          copyBtn = $("copyBtn"), downloadBtn = $("downloadBtn");
      var presetButtons = Array.prototype.slice.call(document.querySelectorAll("[data-preset]"));

      var state = {
        preset: "medium",
        lib: null,
        summarizer: null,
        tokenizer: null,
        device: null,        // "WebGPU" or "WASM"
        loadPromise: null,
        busy: false,
        currentFile: null,   // model file the loader is fetching right now
        lastSummary: ""
      };

      /* ---------- small helpers ---------- */
      function countWords(text) {
        var t = (text || "").trim();
        return t ? t.split(/\s+/).length : 0;
      }
      function updateCounts() {
        var v = inputEl.value;
        countsEl.textContent = countWords(v).toLocaleString() + " words · " + v.length.toLocaleString() + " characters";
      }
      function setStatus(msg, busy) {
        statusLine.innerHTML = "";
        if (busy) {
          var dot = document.createElement("span");
          dot.className = "pulse"; dot.setAttribute("aria-hidden", "true");
          statusLine.appendChild(dot);
        }
        statusLine.appendChild(document.createTextNode(msg));
      }
      function setProgress(pct) {
        if (pct == null) {
          progressTrack.style.display = "none";
          progressTrack.classList.remove("indeterminate");
          progressFill.style.width = "0%";
          return;
        }
        progressTrack.classList.remove("indeterminate");
        progressTrack.style.display = "block";
        progressFill.style.width = Math.max(0, Math.min(100, pct)).toFixed(0) + "%";
      }
      function setProgressIndeterminate() {
        progressTrack.style.display = "block";
        progressTrack.classList.add("indeterminate");
      }
      function showError(title, raw) {
        errorBox.innerHTML = "";
        var strong = document.createElement("strong");
        strong.textContent = title;
        errorBox.appendChild(strong);
        if (raw) {
          var span = document.createElement("span");
          span.className = "raw"; span.textContent = raw;
          errorBox.appendChild(span);
        }
        errorBox.style.display = "block";
      }
      function hideError() { errorBox.style.display = "none"; }

      /* ---------- tokenizer helpers ---------- */
      function countTokens(text) {
        if (!state.tokenizer) return Math.ceil(countWords(text) * 1.4);
        try {
          var out = state.tokenizer(text);
          var ids = out && out.input_ids;
          if (ids && ids.dims) return ids.dims[ids.dims.length - 1];
          if (ids && typeof ids.length === "number") return ids.length;
        } catch (e) { /* fall through to estimate */ }
        return Math.ceil(countWords(text) * 1.4);
      }
      function splitSentences(text) {
        var clean = text.replace(/\s+/g, " ").trim();
        var parts = clean.match(/[^.!?]+[.!?]+["'\u201D\u2019)\]]*\s*|[^.!?]+$/g);
        if (!parts) return clean ? [clean] : [];
        return parts.map(function (s) { return s.trim(); }).filter(Boolean);
      }
      function splitLongSentence(sentence) {
        var words = sentence.split(/\s+/), pieces = [], cur = [];
        for (var i = 0; i < words.length; i++) {
          cur.push(words[i]);
          if (cur.length % 80 === 0 && countTokens(cur.join(" ")) > CHUNK_TOKENS - 40) {
            pieces.push(cur.join(" ")); cur = [];
          }
        }
        if (cur.length) pieces.push(cur.join(" "));
        return pieces;
      }
      function packChunks(text) {
        var sentences = splitSentences(text), chunks = [], cur = [], curTokens = 0;
        function flush() { if (cur.length) { chunks.push(cur.join(" ")); cur = []; curTokens = 0; } }
        sentences.forEach(function (s) {
          var t = countTokens(s);
          if (t > CHUNK_TOKENS) {
            flush();
            splitLongSentence(s).forEach(function (p) { chunks.push(p); });
            return;
          }
          if (cur.length && curTokens + t > CHUNK_TOKENS) flush();
          cur.push(s); curTokens += t;
        });
        flush();
        return chunks.length ? chunks : [text.trim()];
      }

      /* ---------- model loading ---------- */
      var progressFiles = {};
      function onProgress(data) {
        if (!data || !data.file) {
          if (data && data.status === "ready") { setProgress(null); state.currentFile = null; }
          return;
        }
        var short = data.file.split("/").pop();
        if (data.status === "initiate") {
          // Record and log the exact URL being requested, so a failed load
          // names the precise file and address that failed.
          state.currentFile = data.file;
          if (window.console && console.info) {
            console.info("[SummarizeAI] Fetching model file: https://huggingface.co/" + MODEL_ID + "/resolve/main/" + data.file);
          }
        }
        if (data.status === "progress" || data.status === "done") {
          progressFiles[data.file] = (data.status === "done") ? 100 : (data.progress || 0);
        }
        if (data.status === "initiate" || data.status === "download" || data.status === "progress") {
          var pct = (data.status === "progress" && typeof data.progress === "number") ? data.progress : 0;
          setStatus("Downloading " + short + " — " + pct.toFixed(0) + "%", true);
          setProgress(pct);
        }
        if (data.status === "done") {
          setStatus("Downloaded " + short + ".", true);
        }
      }

      function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

      async function loadLibrary() {
        if (state.lib) return state.lib;
        var lastErr = null;
        for (var i = 0; i < LIB_URLS.length; i++) {
          try {
            var lib = await import(LIB_URLS[i]);
            if (lib && lib.env) {
              // Load the model from Hugging Face, in the visitor's browser —
              // no model files are bundled with this page.
              lib.env.allowLocalModels = false;
              lib.env.allowRemoteModels = true;
            }
            state.lib = lib;
            return lib;
          } catch (e) { lastErr = e; }
        }
        throw lastErr || new Error("The summarization library could not be loaded.");
      }

      /* Quick reachability check of the model on Hugging Face, so a dead
         connection fails in seconds instead of halfway through the
         download. Single slash in the URL — a double slash 404s. */
      async function probeModelFiles() {
        var ctrl = ("AbortController" in window) ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 25000) : null;
        try {
          var res = await fetch(MODEL_CONFIG_URL, { signal: ctrl ? ctrl.signal : undefined, cache: "no-store" });
          if (!res.ok) throw new Error("Model files answered HTTP " + res.status);
          try { await res.text(); } catch (e) { /* body already proved reachability */ }
        } finally {
          if (timer) clearTimeout(timer);
        }
      }

      async function createPipeline(lib, useWebGPU) {
        var opts = { dtype: "q8", progress_callback: onProgress };
        if (useWebGPU) {
          setStatus("Preparing the model — trying WebGPU acceleration…", true);
          var s = await lib.pipeline("summarization", MODEL_ID,
            Object.assign({}, opts, { device: "webgpu" }));
          state.device = "WebGPU";
          return s;
        }
        setStatus("Preparing the model — using the WebAssembly engine…", true);
        var s2 = await lib.pipeline("summarization", MODEL_ID, opts);
        state.device = "WASM";
        return s2;
      }

      function ensureModel() {
        if (state.summarizer) return Promise.resolve(state.summarizer);
        if (state.loadPromise) return state.loadPromise;
        state.loadPromise = (async function () {
          setStatus("Loading the summarization library…", true);
          var lib = await loadLibrary();
          var lastErr = null;
          for (var attempt = 1; attempt <= LOAD_ATTEMPTS; attempt++) {
            try {
              await probeModelFiles();
              // WASM only: WebGPU execution produced garbage output that ignored
              // the input (repetition loop) on BART-large, and the page only
              // falls back on errors — not on bad output. WASM is slower but
              // correct in every modern browser.
              var summarizer = await createPipeline(lib, false);
              setProgress(null);
              state.currentFile = null;
              state.summarizer = summarizer;
              state.tokenizer = summarizer.tokenizer;
              return summarizer;
            } catch (e) {
              lastErr = e;
              if (window.console && console.error) {
                console.error("[SummarizeAI] Model load attempt " + attempt + " of " + LOAD_ATTEMPTS +
                  " failed" + (state.currentFile ? " while fetching " + state.currentFile : "") + ":", e);
              }
              if (attempt < LOAD_ATTEMPTS) {
                // Files that finished downloading are kept in the browser
                // cache, so the next attempt continues where this one stopped.
                setProgress(null);
                setStatus("The model download was interrupted — retrying (attempt " +
                  (attempt + 1) + " of " + LOAD_ATTEMPTS + "). Files that finished are kept, so this continues where it left off…", true);
                await delay(attempt === 1 ? 2000 : 5000);
              }
            }
          }
          throw lastErr || new Error("The model could not be loaded.");
        })();
        state.loadPromise.catch(function () { state.loadPromise = null; });
        return state.loadPromise;
      }

      async function rebuildWithWasm() {
        try { if (state.summarizer && state.summarizer.dispose) await state.summarizer.dispose(); } catch (e) {}
        state.summarizer = null; state.loadPromise = null;
        state.summarizer = await state.lib.pipeline("summarization", MODEL_ID,
          { dtype: "q8", progress_callback: onProgress });
        state.tokenizer = state.summarizer.tokenizer;
        state.device = "WASM";
        state.loadPromise = Promise.resolve(state.summarizer);
      }

      async function runSummarizer(text, preset) {
        // Beam search with anti-repetition guards: without these, a seq2seq
        // model's default greedy decoding can fall into a loop and repeat one
        // phrase until it hits the token limit.
        var opts = {
          max_new_tokens: preset.max,
          // min_new_tokens 0: the model's own generation_config sets min_length 56
          // as the default, so omitting this would NOT remove the floor — and a
          // forced floor makes the model pad with loops on short inputs.
          min_new_tokens: 0,
          num_beams: 4,
          no_repeat_ngram_size: 3,
          repetition_penalty: 1.5,
          early_stopping: true
        };
        // BART takes the document as raw text — no task prefix.
        var input = text;
        try {
          var out = await state.summarizer(input, opts);
          return (out && out[0] && out[0].summary_text || "").trim();
        } catch (e) {
          if (state.device === "WebGPU") {
            setStatus("WebGPU hit a problem — switching to WebAssembly and retrying…", true);
            await rebuildWithWasm();
            var out2 = await state.summarizer(input, opts);
            return (out2 && out2[0] && out2[0].summary_text || "").trim();
          }
          throw e;
        }
      }

      async function summarizeLong(text, preset, depth) {
        var chunks = packChunks(text);
        if (chunks.length === 1) {
          setStatus("Summarizing…", true);
          setProgressIndeterminate();
          return { summary: await runSummarizer(chunks[0], preset), chunks: 1 };
        }
        var parts = [];
        for (var i = 0; i < chunks.length; i++) {
          setStatus("Summarizing chunk " + (i + 1) + " of " + chunks.length + "…", true);
          setProgress((i / chunks.length) * 100);
          parts.push(await runSummarizer(chunks[i], preset));
        }
        setProgress(100);
        var joined = parts.join(" ");
        if (depth < 2 && countTokens(joined) > preset.max) {
          setStatus("First pass done — running a second pass to reach the " + state.preset + " length…", true);
          var second = await summarizeLong(joined, preset, depth + 1);
          return { summary: second.summary, chunks: chunks.length };
        }
        return { summary: joined, chunks: chunks.length };
      }

      /* ---------- history (optional backend) ---------- */
      // History only works when a backend URL is set in src/config.js.
      // With no backend configured (or if it is unreachable) this whole
      // feature stays silent — summarization is never affected.
      var API_BASE = (window.SUMMARIZEAI_CONFIG && window.SUMMARIZEAI_CONFIG.apiBaseUrl || "").replace(/\/+$/, "");
      var historySection = $("historySection"), historyList = $("historyList"), historyEmpty = $("historyEmpty");

      function saveSummaryToHistory(record) {
        if (!API_BASE) return;
        fetch(API_BASE + "/api/summaries", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(record)
        }).then(function () { loadHistory(); }).catch(function () { /* history is best-effort */ });
      }

      function deleteHistoryItem(id) {
        if (!API_BASE) return;
        fetch(API_BASE + "/api/summaries/" + id, { method: "DELETE" })
          .then(function () { loadHistory(); })
          .catch(function () { /* silent */ });
      }

      function renderHistory(items) {
        historyList.innerHTML = "";
        if (!items || !items.length) {
          historyEmpty.style.display = "block";
          historySection.style.display = "block";
          return;
        }
        historyEmpty.style.display = "none";
        items.forEach(function (item) {
          var wrap = document.createElement("div");
          wrap.className = "history-item";
          var meta = document.createElement("p");
          meta.className = "history-meta";
          var when = item.created_at ? new Date(item.created_at).toLocaleString() : "";
          meta.textContent = when + " · " + item.input_words + " words → " + item.output_words + " words · " + item.model;
          wrap.appendChild(meta);
          var full = item.summary_text || "";
          var text = document.createElement("p");
          text.className = "history-text";
          text.textContent = full.length > 220 ? full.slice(0, 220) + "…" : full;
          wrap.appendChild(text);
          var actions = document.createElement("div");
          actions.className = "history-actions";
          if (full.length > 220) {
            var viewBtn = document.createElement("button");
            viewBtn.type = "button"; viewBtn.className = "btn"; viewBtn.textContent = "Show full";
            viewBtn.addEventListener("click", function () {
              var expanded = text.textContent === full;
              text.textContent = expanded ? full.slice(0, 220) + "…" : full;
              viewBtn.textContent = expanded ? "Show full" : "Show less";
            });
            actions.appendChild(viewBtn);
          }
          var loadBtn = document.createElement("button");
          loadBtn.type = "button"; loadBtn.className = "btn"; loadBtn.textContent = "Load original text";
          loadBtn.addEventListener("click", function () {
            inputEl.value = item.original_text || "";
            updateCounts(); hideError();
            inputEl.focus();
            window.scrollTo({ top: 0, behavior: "smooth" });
          });
          actions.appendChild(loadBtn);
          var delBtn = document.createElement("button");
          delBtn.type = "button"; delBtn.className = "btn"; delBtn.textContent = "Delete";
          delBtn.addEventListener("click", function () { deleteHistoryItem(item.id); });
          actions.appendChild(delBtn);
          wrap.appendChild(actions);
          historyList.appendChild(wrap);
        });
        historySection.style.display = "block";
      }

      function loadHistory() {
        if (!API_BASE || !historySection) return;
        fetch(API_BASE + "/api/summaries?limit=20")
          .then(function (res) { if (!res.ok) throw new Error("HTTP " + res.status); return res.json(); })
          .then(function (items) { renderHistory(items); })
          .catch(function () { /* backend unreachable: history stays hidden */ });
      }

      /* ---------- actions ---------- */
      async function onGenerate() {
        if (state.busy) return;
        hideError();
        var text = inputEl.value.trim();
        var words = countWords(text);
        if (!text) {
          showError("There is nothing to summarize yet. ", "Paste a text of at least 30 words, or use “Load sample text” to try the built-in article.");
          inputEl.focus();
          return;
        }
        if (words < 30) {
          showError("That text is too short — " + words + (words === 1 ? " word" : " words") + ". ",
            "The model needs at least 30 words to summarize reliably. Paste a longer passage, or use “Load sample text”.");
          inputEl.focus();
          return;
        }
        state.busy = true;
        generateBtn.disabled = true; sampleBtn.disabled = true; clearBtn.disabled = true;
        generateBtn.textContent = "Working…";
        statusNote.textContent = state.summarizer ? "" :
          "First run only: the model (about 466 MB, quantized) downloads once from Hugging Face, then stays cached in your browser. If the connection drops, the download retries on its own — keep this tab open.";
        var t0 = performance.now();
        try {
          await ensureModel();
          var preset = PRESETS[state.preset];
          var result = await summarizeLong(text, preset, 0);
          var summary = result.summary;
          if (!summary) throw new Error("The model returned an empty summary.");
          var secs = (performance.now() - t0) / 1000;
          var sWords = countWords(summary);
          var compression = words ? Math.max(0, Math.round((1 - sWords / words) * 100)) : 0;

          state.lastSummary = summary;
          summaryTextEl.textContent = summary;
          resultEngine.textContent = "Engine: " + state.device + " · Length: " + state.preset;
          $("statOriginal").textContent = words.toLocaleString() + (words === 1 ? " word" : " words");
          $("statSummary").textContent = sWords.toLocaleString() + (sWords === 1 ? " word" : " words");
          $("statCompression").textContent = compression + "% shorter";
          $("statTime").textContent = secs < 60 ? secs.toFixed(1) + "s" : Math.floor(secs / 60) + "m " + Math.round(secs % 60) + "s";
          $("statChunks").textContent = String(result.chunks);
          resultPanel.style.display = "block";
          resultPanel.classList.remove("shown");
          void resultPanel.offsetWidth; // restart the fade-in
          resultPanel.classList.add("shown");
          setProgress(null);
          setStatus("Done — summarized on this device (" + state.device + ").", false);
          statusNote.textContent = "";
          resultPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
          // Best-effort: save to History if a backend is configured.
          // No backend (or an unreachable one) changes nothing here.
          saveSummaryToHistory({
            original_text: text,
            summary_text: summary,
            model: MODEL_ID,
            input_words: words,
            output_words: sWords
          });
        } catch (err) {
          setProgress(null);
          setStatus("Something went wrong.", false);
          statusNote.textContent = "";
          if (window.console && console.error) console.error("[SummarizeAI] Generate failed:", err);
          var detail = (err && err.message ? err.message : String(err));
          if (!state.summarizer && state.currentFile) {
            detail += " — failed while fetching " + state.currentFile +
              " (https://huggingface.co/" + MODEL_ID + "/resolve/main/" + state.currentFile + ")";
          }
          showError("The summary could not be generated. ",
            "The model files did not finish loading, even after automatic retries — the connection dropped while they were downloading from Hugging Face. Files that did download are saved in your browser, so press “Generate summary” again to continue rather than start over. On a slow connection the first download (about 466 MB) can take a while. Details: " + detail);
        } finally {
          state.busy = false;
          generateBtn.disabled = false; sampleBtn.disabled = false; clearBtn.disabled = false;
          generateBtn.textContent = "Generate summary";
        }
      }

      /* ---------- wiring ---------- */
      inputEl.addEventListener("input", updateCounts);
      sampleBtn.addEventListener("click", function () {
        inputEl.value = SAMPLE_TEXT;
        updateCounts(); hideError();
        setStatus("Sample loaded — a " + countWords(SAMPLE_TEXT) + "-word article on the Transformer architecture. Choose a length and generate.", false);
        inputEl.focus();
      });
      clearBtn.addEventListener("click", function () {
        inputEl.value = "";
        updateCounts(); hideError();
        resultPanel.style.display = "none";
        resultPanel.classList.remove("shown");
        state.lastSummary = "";
        setStatus("Cleared. Paste a text of at least 30 words to begin.", false);
        inputEl.focus();
      });
      presetButtons.forEach(function (btn) {
        btn.addEventListener("click", function () {
          state.preset = btn.getAttribute("data-preset");
          presetButtons.forEach(function (b) { b.setAttribute("aria-checked", b === btn ? "true" : "false"); });
        });
      });
      generateBtn.addEventListener("click", onGenerate);
      copyBtn.addEventListener("click", function () {
        if (!state.lastSummary) return;
        function done() {
          var old = copyBtn.textContent;
          copyBtn.textContent = "Copied";
          setTimeout(function () { copyBtn.textContent = old; }, 1800);
        }
        if (navigator.clipboard && window.isSecureContext) {
          navigator.clipboard.writeText(state.lastSummary).then(done, function () { fallbackCopy(); done(); });
        } else { fallbackCopy(); done(); }
        function fallbackCopy() {
          var ta = document.createElement("textarea");
          ta.value = state.lastSummary;
          ta.style.position = "fixed"; ta.style.opacity = "0";
          document.body.appendChild(ta); ta.select();
          try { document.execCommand("copy"); } catch (e) {}
          document.body.removeChild(ta);
        }
      });
      downloadBtn.addEventListener("click", function () {
        if (!state.lastSummary) return;
        var blob = new Blob([state.lastSummary], { type: "text/plain;charset=utf-8" });
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url; a.download = "summary.txt";
        document.body.appendChild(a); a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      });

      /* ---------- scroll reveal ---------- */
      (function setupReveal() {
        var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        var targets = document.querySelectorAll(".reveal");
        if (reduce || !("IntersectionObserver" in window) || !targets.length) return;
        document.documentElement.classList.add("reveal-on");
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-visible");
              io.unobserve(entry.target);
            }
          });
        }, { threshold: 0, rootMargin: "0px 0px 80px 0px" });
        targets.forEach(function (el) { io.observe(el); });
      })();

      updateCounts();
      loadHistory();
    })();
