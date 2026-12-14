(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) {
    module.exports = factory();
  } else {
    root.PhotoFixerCore = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var FORMAT_META = {
    jpg: { mime: "image/jpeg", ext: "jpg", label: "JPG", supportsQuality: true },
    png: { mime: "image/png", ext: "png", label: "PNG", supportsQuality: false },
    webp: { mime: "image/webp", ext: "webp", label: "WebP", supportsQuality: true }
  };

  var SIZE_LIMITS = {
    original: 0,
    large: 2048,
    medium: 1280,
    small: 800
  };

  /**
   * Hand-written JPEG APP1 EXIF reader (no external library).
   * Inspects whether a GPS IFD pointer (tag 0x8825) exists and reads camera Make (0x010F) / Model (0x0110).
   */
  function readJpegExif(arrayBuffer) {
    var result = { isJpeg: false, hasLocation: false, camera: null };
    if (!arrayBuffer || arrayBuffer.byteLength < 12) {
      return result;
    }

    var view = new DataView(arrayBuffer);
    if (view.getUint16(0, false) !== 0xffd8) {
      return result;
    }
    result.isJpeg = true;

    var length = view.byteLength;
    var offset = 2;

    while (offset + 4 <= length) {
      if (view.getUint8(offset) !== 0xff) {
        break;
      }
      // Skip fill bytes (0xFF)
      while (offset < length && view.getUint8(offset) === 0xff) {
        offset++;
      }
      if (offset >= length) {
        break;
      }
      var marker = view.getUint8(offset);
      offset++;

      // Start of Scan (0xDA) or End of Image (0xD9): metadata segments end here
      if (marker === 0xda || marker === 0xd9) {
        break;
      }
      // Standalone markers without length
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        continue;
      }

      if (offset + 2 > length) {
        break;
      }
      var segLength = view.getUint16(offset, false);
      if (segLength < 2 || offset + segLength > length) {
        break;
      }

      // APP1 marker (0xE1) with "Exif\0\0" header
      if (marker === 0xe1 && segLength >= 16) {
        var headerStart = offset + 2;
        if (
          view.getUint8(headerStart) === 0x45 && // E
          view.getUint8(headerStart + 1) === 0x78 && // x
          view.getUint8(headerStart + 2) === 0x69 && // i
          view.getUint8(headerStart + 3) === 0x66 && // f
          view.getUint8(headerStart + 4) === 0x00 &&
          view.getUint8(headerStart + 5) === 0x00
        ) {
          var tiffStart = headerStart + 6;
          var segEnd = offset + segLength;
          var parsed = parseTiffExif(view, tiffStart, segEnd);
          if (parsed.hasLocation) {
            result.hasLocation = true;
          }
          if (parsed.camera && !result.camera) {
            result.camera = parsed.camera;
          }
          break;
        }
      }

      offset += segLength;
    }

    return result;
  }

  function parseTiffExif(view, tiffStart, limit) {
    var out = { hasLocation: false, camera: null };
    if (tiffStart + 8 > limit) {
      return out;
    }

    var endianMarker = view.getUint16(tiffStart, false);
    var littleEndian;
    if (endianMarker === 0x4949) {
      littleEndian = true; // "II"
    } else if (endianMarker === 0x4d4d) {
      littleEndian = false; // "MM"
    } else {
      return out;
    }

    if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) {
      return out;
    }

    var ifd0RelOffset = view.getUint32(tiffStart + 4, littleEndian);
    var ifd0Offset = tiffStart + ifd0RelOffset;
    if (ifd0Offset + 2 > limit) {
      return out;
    }

    var entryCount = view.getUint16(ifd0Offset, littleEndian);
    var make = "";
    var model = "";
    var gpsIfdPointer = 0;

    for (var i = 0; i < entryCount; i++) {
      var entryOffset = ifd0Offset + 2 + i * 12;
      if (entryOffset + 12 > limit) {
        break;
      }
      var tag = view.getUint16(entryOffset, littleEndian);
      var type = view.getUint16(entryOffset + 2, littleEndian);
      var count = view.getUint32(entryOffset + 4, littleEndian);

      if (tag === 0x010f && type === 2) {
        make = readAsciiTag(view, tiffStart, entryOffset, count, littleEndian, limit);
      } else if (tag === 0x0110 && type === 2) {
        model = readAsciiTag(view, tiffStart, entryOffset, count, littleEndian, limit);
      } else if (tag === 0x8825) {
        // GPSInfo IFD pointer
        gpsIfdPointer = view.getUint32(entryOffset + 8, littleEndian);
      }
    }

    if (gpsIfdPointer > 0) {
      var gpsOffset = tiffStart + gpsIfdPointer;
      if (gpsOffset + 2 <= limit) {
        var gpsCount = view.getUint16(gpsOffset, littleEndian);
        // Check if GPS IFD has latitude (0x0002) or longitude (0x0004) tags, or non-empty GPS tags
        for (var g = 0; g < gpsCount; g++) {
          var gEntry = gpsOffset + 2 + g * 12;
          if (gEntry + 12 > limit) {
            break;
          }
          var gTag = view.getUint16(gEntry, littleEndian);
          if (gTag === 0x0002 || gTag === 0x0004 || gTag === 0x0001 || gTag === 0x0003) {
            out.hasLocation = true;
            break;
          }
        }
      }
    }

    out.camera = combineCameraName(make, model);
    return out;
  }

  function readAsciiTag(view, tiffStart, entryOffset, count, littleEndian, limit) {
    if (count === 0 || count > 256) {
      return "";
    }
    var valueStart;
    if (count <= 4) {
      valueStart = entryOffset + 8;
    } else {
      var rel = view.getUint32(entryOffset + 8, littleEndian);
      valueStart = tiffStart + rel;
    }
    if (valueStart < 0 || valueStart + count > limit) {
      return "";
    }
    var chars = [];
    for (var i = 0; i < count; i++) {
      var code = view.getUint8(valueStart + i);
      if (code === 0) {
        break;
      }
      if (code >= 32 && code <= 126) {
        chars.push(String.fromCharCode(code));
      }
    }
    return chars.join("").trim();
  }

  function combineCameraName(make, model) {
    var cleanMake = (make || "").replace(/\s+/g, " ").trim();
    var cleanModel = (model || "").replace(/\s+/g, " ").trim();
    if (!cleanMake && !cleanModel) {
      return null;
    }
    if (!cleanMake) {
      return cleanModel;
    }
    if (!cleanModel) {
      return cleanMake;
    }
    var lowerMake = cleanMake.toLowerCase();
    var lowerModel = cleanModel.toLowerCase();
    var makeFirstWord = lowerMake.split(" ")[0];
    if (lowerModel.indexOf(lowerMake) === 0 || (makeFirstWord.length >= 3 && lowerModel.indexOf(makeFirstWord) === 0)) {
      return cleanModel;
    }
    return cleanMake + " " + cleanModel;
  }

  function isHeicFile(file, headerBytes) {
    var name = file && file.name ? file.name.toLowerCase() : "";
    var type = file && file.type ? file.type.toLowerCase() : "";
    if (type === "image/heic" || type === "image/heif" || type === "image/heic-sequence" || type === "image/heif-sequence") {
      return true;
    }
    if (/\.(heic|heif)$/i.test(name)) {
      return true;
    }
    if (headerBytes && headerBytes.byteLength >= 12) {
      var u8 = new Uint8Array(headerBytes, 0, Math.min(24, headerBytes.byteLength));
      var boxType = String.fromCharCode(u8[4], u8[5], u8[6], u8[7]);
      if (boxType === "ftyp") {
        var brand = String.fromCharCode(u8[8], u8[9], u8[10], u8[11]);
        if (/^(heic|heix|hevc|hevx|mif1|msf1|heis|hevm|hevs)$/.test(brand)) {
          return true;
        }
      }
    }
    return false;
  }

  function computeTargetDimensions(width, height, sizePreset) {
    var w = Math.max(1, Math.round(width));
    var h = Math.max(1, Math.round(height));
    var maxSide = SIZE_LIMITS[sizePreset] || 0;
    if (!maxSide) {
      return { width: w, height: h };
    }
    var longest = Math.max(w, h);
    if (longest <= maxSide) {
      return { width: w, height: h };
    }
    var scale = maxSide / longest;
    return {
      width: Math.max(1, Math.round(w * scale)),
      height: Math.max(1, Math.round(h * scale))
    };
  }

  function buildOutputFilename(originalName, outputFormatKey) {
    var meta = FORMAT_META[outputFormatKey] || FORMAT_META.jpg;
    var base = (originalName || "photo").trim();
    var lastDot = base.lastIndexOf(".");
    if (lastDot > 0) {
      base = base.slice(0, lastDot);
    }
    base = base || "photo";
    return base + "." + meta.ext;
  }

  function formatBytes(bytes) {
    if (typeof bytes !== "number" || !isFinite(bytes) || bytes < 0) {
      return "0 B";
    }
    if (bytes < 1024) {
      return bytes + " B";
    }
    if (bytes < 1024 * 1024) {
      return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + " KB";
    }
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }

  function formatSavings(oldBytes, newBytes) {
    if (!oldBytes || oldBytes <= 0) {
      return "";
    }
    var diff = oldBytes - newBytes;
    var pct = Math.round((Math.abs(diff) / oldBytes) * 100);
    if (diff > 0) {
      return pct + "% smaller";
    }
    if (diff < 0) {
      return pct + "% larger";
    }
    return "same size";
  }

  function formatExifLine(exifInfo) {
    if (!exifInfo || !exifInfo.isJpeg) {
      return "Location and camera data: Removed on save";
    }
    var parts = ["Location found: " + (exifInfo.hasLocation ? "yes" : "no")];
    if (exifInfo.camera) {
      parts.push("Camera: " + exifInfo.camera);
    }
    parts.push("Removed");
    return parts.join(" · ");
  }

  // --- Browser UI Controller ---
  var heicLoadPromise = null;

  function loadHeicDecoder(scriptPath) {
    if (typeof window === "undefined") {
      return Promise.reject(new Error("No browser window"));
    }
    if (window.HeicTo) {
      return Promise.resolve(window.HeicTo);
    }
    if (heicLoadPromise) {
      return heicLoadPromise;
    }
    heicLoadPromise = new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = scriptPath || "assets/vendor/heic-to.js";
      script.async = true;
      script.onload = function () {
        if (window.HeicTo) {
          resolve(window.HeicTo);
        } else {
          heicLoadPromise = null;
          reject(new Error("HEIC decoder loaded but HeicTo was not found."));
        }
      };
      script.onerror = function () {
        heicLoadPromise = null;
        reject(new Error("HEIC decoder script could not be loaded."));
      };
      document.head.appendChild(script);
    });
    return heicLoadPromise;
  }

  function decodeBlobToBitmap(blob) {
    if (typeof createImageBitmap === "function") {
      try {
        return createImageBitmap(blob, { imageOrientation: "from-image" }).catch(function () {
          return createImageBitmap(blob);
        });
      } catch (_e) {
        return createImageBitmap(blob);
      }
    }
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("Could not decode image."));
      };
      img.src = url;
    });
  }

  function canvasToBlob(canvas, mimeType, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(
        function (blob) {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error("Could not save the image."));
          }
        },
        mimeType,
        quality
      );
    });
  }

  async function processSingleFile(file, settings, options) {
    var heicScriptPath = options.heicScriptPath;
    var onStatus = options.onStatus;

    var arrayBuffer = await file.arrayBuffer();
    var exifInfo = readJpegExif(arrayBuffer);
    var isHeic = isHeicFile(file, arrayBuffer);
    var sourceBlob = file;

    if (isHeic) {
      var decodedWithVendor = false;
      try {
        if (!window.HeicTo && onStatus) {
          onStatus("Getting the HEIC decoder ready\u2026");
        }
        var HeicTo = await loadHeicDecoder(heicScriptPath);
        if (onStatus) {
          onStatus("");
        }
        var confirmed = typeof HeicTo.isHeic === "function" ? await HeicTo.isHeic(file) : true;
        if (confirmed) {
          sourceBlob = await HeicTo({ blob: file, type: "image/png" });
          decodedWithVendor = true;
        }
      } catch (_vendorErr) {
        if (onStatus) {
          onStatus("");
        }
        // Fallback: Safari 17+ / iOS 17+ can decode HEIC natively via createImageBitmap.
        // If native decode also fails below, we return a clear plain error.
        decodedWithVendor = false;
      }

      if (!decodedWithVendor) {
        try {
          // Test native decode before continuing
          var testBitmap = await decodeBlobToBitmap(sourceBlob);
          if (testBitmap && typeof testBitmap.close === "function") {
            testBitmap.close();
          }
        } catch (_nativeErr) {
          throw new Error(
            "This browser needs the HEIC decoder (assets/vendor/heic-to.js) to open HEIC photos. Try again after adding that file, or open this page in Safari."
          );
        }
      }
    }

    var drawable;
    try {
      drawable = await decodeBlobToBitmap(sourceBlob);
    } catch (_decodeErr) {
      throw new Error("Could not open this file. It may be damaged or not a supported image format.");
    }

    var srcWidth = drawable.width || drawable.naturalWidth;
    var srcHeight = drawable.height || drawable.naturalHeight;
    if (!srcWidth || !srcHeight) {
      if (drawable && typeof drawable.close === "function") {
        drawable.close();
      }
      throw new Error("This file does not appear to contain a readable image.");
    }

    var target = computeTargetDimensions(srcWidth, srcHeight, settings.size);
    var canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    var ctx = canvas.getContext("2d");
    if (!ctx) {
      if (drawable && typeof drawable.close === "function") {
        drawable.close();
      }
      throw new Error("Your browser could not start image processing.");
    }

    var requestedFormat = FORMAT_META[settings.format] ? settings.format : "jpg";
    var actualFormat = requestedFormat;
    var fallbackNote = "";

    // Fill transparent areas with white for JPG output
    if (requestedFormat === "jpg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, target.width, target.height);
    }

    ctx.drawImage(drawable, 0, 0, target.width, target.height);
    if (drawable && typeof drawable.close === "function") {
      drawable.close();
    }

    var qualityValue = Math.min(1, Math.max(0.1, (Number(settings.quality) || 85) / 100));
    var outBlob = await canvasToBlob(
      canvas,
      FORMAT_META[requestedFormat].mime,
      FORMAT_META[requestedFormat].supportsQuality ? qualityValue : undefined
    );

    // If browser cannot encode WebP, canvas.toBlob silently returns PNG: fall back to JPG and note it
    if (requestedFormat === "webp" && outBlob.type !== "image/webp") {
      actualFormat = "jpg";
      // Re-draw onto a white background so transparent pixels do not turn black in JPG
      var fallbackCanvas = document.createElement("canvas");
      fallbackCanvas.width = target.width;
      fallbackCanvas.height = target.height;
      var fCtx = fallbackCanvas.getContext("2d");
      fCtx.fillStyle = "#ffffff";
      fCtx.fillRect(0, 0, target.width, target.height);
      fCtx.drawImage(canvas, 0, 0);
      outBlob = await canvasToBlob(fallbackCanvas, "image/jpeg", qualityValue);
      fallbackNote = "Your browser could not save WebP, so this file was saved as JPG instead.";
    }

    var outFilename = buildOutputFilename(file.name, actualFormat);
    var objectUrl = URL.createObjectURL(outBlob);

    return {
      ok: true,
      originalName: file.name,
      outputName: outFilename,
      oldSize: file.size,
      newSize: outBlob.size,
      width: target.width,
      height: target.height,
      exifLine: formatExifLine(exifInfo),
      fallbackNote: fallbackNote,
      blob: outBlob,
      url: objectUrl
    };
  }

  function canShareFile(file) {
    try {
      return (
        typeof navigator !== "undefined" &&
        typeof navigator.canShare === "function" &&
        typeof navigator.share === "function" &&
        navigator.canShare({ files: [file] })
      );
    } catch (_e) {
      return false;
    }
  }

  function initTool(container) {
    var defaultFormat = container.getAttribute("data-format") || "jpg";
    var defaultSize = container.getAttribute("data-size") || "original";
    var defaultQuality = Number(container.getAttribute("data-quality") || "85");
    var preloadHeic = container.getAttribute("data-preload-heic") === "true";
    var heicScriptPath = container.getAttribute("data-heic-src") || "assets/vendor/heic-to.js";

    var state = {
      format: FORMAT_META[defaultFormat] ? defaultFormat : "jpg",
      size: Object.prototype.hasOwnProperty.call(SIZE_LIMITS, defaultSize) ? defaultSize : "original",
      quality: isNaN(defaultQuality) ? 85 : Math.min(95, Math.max(40, defaultQuality)),
      files: [],
      results: [],
      runId: 0
    };

    var dropZone = container.querySelector(".drop-zone");
    var fileInput = container.querySelector(".drop-zone-input");
    var formatButtons = container.querySelectorAll("[data-format-option]");
    var sizeSelect = container.querySelector("[data-size-select]");
    var qualityGroup = container.querySelector("[data-quality-group]");
    var qualityInput = container.querySelector("[data-quality-input]");
    var qualityReadout = container.querySelector("[data-quality-value]");
    var statusEl = container.querySelector("[data-tool-status]");
    var resultsSection = container.querySelector("[data-results-section]");
    var resultsSummary = container.querySelector("[data-results-summary]");
    var resultsList = container.querySelector("[data-results-list]");
    var startOverBtn = container.querySelector("[data-start-over]");

    function syncControlsUI() {
      for (var i = 0; i < formatButtons.length; i++) {
        var btn = formatButtons[i];
        var val = btn.getAttribute("data-format-option");
        btn.setAttribute("aria-pressed", val === state.format ? "true" : "false");
      }
      if (sizeSelect) {
        sizeSelect.value = state.size;
      }
      if (qualityInput) {
        qualityInput.value = String(state.quality);
      }
      if (qualityReadout) {
        qualityReadout.textContent = state.quality + "%";
      }
      if (qualityGroup) {
        qualityGroup.hidden = !FORMAT_META[state.format].supportsQuality;
      }
    }

    function setStatus(message) {
      if (!statusEl) {
        return;
      }
      if (message) {
        statusEl.textContent = message;
        statusEl.hidden = false;
      } else {
        statusEl.textContent = "";
        statusEl.hidden = true;
      }
    }

    function revokeCurrentUrls() {
      for (var i = 0; i < state.results.length; i++) {
        if (state.results[i] && state.results[i].url) {
          URL.revokeObjectURL(state.results[i].url);
        }
      }
      state.results = [];
    }

    function renderResults(doneCount, totalCount) {
      if (!resultsSection || !resultsList || !resultsSummary) {
        return;
      }
      if (totalCount === 0) {
        resultsSection.hidden = true;
        resultsList.innerHTML = "";
        return;
      }

      resultsSection.hidden = false;
      if (doneCount < totalCount) {
        resultsSummary.textContent = "Working on " + (doneCount + 1) + " of " + totalCount + " photos\u2026";
      } else {
        resultsSummary.textContent = totalCount === 1 ? "1 photo ready" : totalCount + " photos ready";
      }

      resultsList.innerHTML = "";
      for (var i = 0; i < state.results.length; i++) {
        var item = state.results[i];
        var li = document.createElement("li");
        li.className = item.ok ? "result-card" : "result-card is-error";

        var mainDiv = document.createElement("div");
        mainDiv.className = "result-main";

        if (item.ok) {
          var thumb = document.createElement("img");
          thumb.className = "result-thumb";
          thumb.src = item.url;
          thumb.alt = "Preview of " + item.outputName;
          mainDiv.appendChild(thumb);
        } else {
          var placeholder = document.createElement("div");
          placeholder.className = "result-thumb-placeholder";
          placeholder.setAttribute("aria-hidden", "true");
          placeholder.textContent = "Error";
          mainDiv.appendChild(placeholder);
        }

        var metaDiv = document.createElement("div");
        metaDiv.className = "result-meta";

        var nameEl = document.createElement("p");
        nameEl.className = "result-name";
        nameEl.textContent = item.ok ? item.outputName : item.originalName;
        metaDiv.appendChild(nameEl);

        if (item.ok) {
          var sizesEl = document.createElement("p");
          sizesEl.className = "result-sizes";
          var savingsText = formatSavings(item.oldSize, item.newSize);
          sizesEl.appendChild(document.createTextNode(formatBytes(item.oldSize) + " \u2192 " + formatBytes(item.newSize)));
          if (savingsText) {
            sizesEl.appendChild(document.createTextNode(" "));
            var span = document.createElement("span");
            span.className = item.newSize < item.oldSize ? "result-savings" : "";
            span.textContent = "(" + savingsText + ")";
            sizesEl.appendChild(span);
          }
          metaDiv.appendChild(sizesEl);

          var exifEl = document.createElement("p");
          exifEl.className = "result-exif";
          exifEl.textContent = item.exifLine;
          metaDiv.appendChild(exifEl);

          if (item.fallbackNote) {
            var noteEl = document.createElement("p");
            noteEl.className = "result-note";
            noteEl.textContent = item.fallbackNote;
            metaDiv.appendChild(noteEl);
          }
        } else {
          var errEl = document.createElement("p");
          errEl.className = "result-error";
          errEl.textContent = item.error;
          metaDiv.appendChild(errEl);
        }

        mainDiv.appendChild(metaDiv);
        li.appendChild(mainDiv);

        if (item.ok) {
          var actionsDiv = document.createElement("div");
          actionsDiv.className = "result-actions";

          var downloadLink = document.createElement("a");
          downloadLink.className = "btn-download";
          downloadLink.href = item.url;
          downloadLink.download = item.outputName;
          downloadLink.textContent = "Download";
          downloadLink.setAttribute("aria-label", "Download " + item.outputName);
          actionsDiv.appendChild(downloadLink);

          if (typeof File === "function") {
            var shareFile = new File([item.blob], item.outputName, { type: item.blob.type });
            if (canShareFile(shareFile)) {
              var shareBtn = document.createElement("button");
              shareBtn.type = "button";
              shareBtn.className = "btn-share";
              shareBtn.textContent = "Save / Share";
              shareBtn.setAttribute("aria-label", "Save or share " + item.outputName);
              (function (fileToShare) {
                shareBtn.addEventListener("click", function () {
                  navigator.share({ files: [fileToShare], title: fileToShare.name }).catch(function () {
                    // User cancelled share sheet; do nothing
                  });
                });
              })(shareFile);
              actionsDiv.appendChild(shareBtn);
            }
          }

          li.appendChild(actionsDiv);
        }

        resultsList.appendChild(li);
      }
    }

    async function runProcessing(filesToProcess) {
      var myRun = ++state.runId;
      revokeCurrentUrls();
      setStatus("");

      if (!filesToProcess || filesToProcess.length === 0) {
        renderResults(0, 0);
        return;
      }

      renderResults(0, filesToProcess.length);

      for (var i = 0; i < filesToProcess.length; i++) {
        if (state.runId !== myRun) {
          return;
        }
        var file = filesToProcess[i];
        try {
          var processed = await processSingleFile(
            file,
            { format: state.format, size: state.size, quality: state.quality },
            {
              heicScriptPath: heicScriptPath,
              onStatus: function (msg) {
                if (state.runId === myRun) {
                  setStatus(msg);
                }
              }
            }
          );
          if (state.runId !== myRun) {
            URL.revokeObjectURL(processed.url);
            return;
          }
          state.results.push(processed);
        } catch (err) {
          if (state.runId !== myRun) {
            return;
          }
          state.results.push({
            ok: false,
            originalName: file && file.name ? file.name : "Unnamed file",
            error: err && err.message ? err.message : "Could not process this file."
          });
        }
        renderResults(i + 1, filesToProcess.length);
      }

      if (state.runId === myRun) {
        setStatus("");
      }
    }

    function addFiles(fileList) {
      if (!fileList || fileList.length === 0) {
        return;
      }
      var incoming = Array.prototype.slice.call(fileList);
      state.files = state.files.concat(incoming);
      runProcessing(state.files);
    }

    // Drop zone interactions
    if (fileInput) {
      fileInput.addEventListener("change", function () {
        if (fileInput.files && fileInput.files.length > 0) {
          addFiles(fileInput.files);
          fileInput.value = "";
        }
      });
    }

    if (dropZone) {
      var dragDepth = 0;
      dropZone.addEventListener("dragenter", function (e) {
        e.preventDefault();
        dragDepth++;
        dropZone.classList.add("is-dragover");
      });
      dropZone.addEventListener("dragover", function (e) {
        e.preventDefault();
      });
      dropZone.addEventListener("dragleave", function () {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) {
          dropZone.classList.remove("is-dragover");
        }
      });
      dropZone.addEventListener("drop", function (e) {
        e.preventDefault();
        dragDepth = 0;
        dropZone.classList.remove("is-dragover");
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          addFiles(e.dataTransfer.files);
        }
      });
    }

    // Controls
    for (var i = 0; i < formatButtons.length; i++) {
      formatButtons[i].addEventListener("click", function () {
        var next = this.getAttribute("data-format-option");
        if (next && next !== state.format && FORMAT_META[next]) {
          state.format = next;
          syncControlsUI();
          if (state.files.length > 0) {
            runProcessing(state.files);
          }
        }
      });
    }

    if (sizeSelect) {
      sizeSelect.addEventListener("change", function () {
        if (Object.prototype.hasOwnProperty.call(SIZE_LIMITS, sizeSelect.value)) {
          state.size = sizeSelect.value;
          if (state.files.length > 0) {
            runProcessing(state.files);
          }
        }
      });
    }

    if (qualityInput) {
      qualityInput.addEventListener("input", function () {
        state.quality = Number(qualityInput.value) || 85;
        if (qualityReadout) {
          qualityReadout.textContent = state.quality + "%";
        }
      });
      qualityInput.addEventListener("change", function () {
        state.quality = Number(qualityInput.value) || 85;
        if (qualityReadout) {
          qualityReadout.textContent = state.quality + "%";
        }
        if (state.files.length > 0) {
          runProcessing(state.files);
        }
      });
    }

    if (startOverBtn) {
      startOverBtn.addEventListener("click", function () {
        state.runId++;
        state.files = [];
        revokeCurrentUrls();
        setStatus("");
        renderResults(0, 0);
        if (fileInput) {
          fileInput.value = "";
        }
      });
    }

    syncControlsUI();

    // On the two HEIC pages, preload the HEIC decoder after page load completes
    if (preloadHeic) {
      var triggerPreload = function () {
        loadHeicDecoder(heicScriptPath).catch(function () {
          // Silently ignore preload failure until user actually drops a HEIC file
        });
      };
      if (document.readyState === "complete") {
        triggerPreload();
      } else {
        window.addEventListener("load", triggerPreload, { once: true });
      }
    }
  }

  if (typeof document !== "undefined") {
    var boot = function () {
      var tools = document.querySelectorAll("[data-photo-tool]");
      for (var i = 0; i < tools.length; i++) {
        initTool(tools[i]);
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot);
    } else {
      boot();
    }
  }

  return {
    readJpegExif: readJpegExif,
    combineCameraName: combineCameraName,
    isHeicFile: isHeicFile,
    computeTargetDimensions: computeTargetDimensions,
    buildOutputFilename: buildOutputFilename,
    formatBytes: formatBytes,
    formatSavings: formatSavings,
    formatExifLine: formatExifLine
  };
});
