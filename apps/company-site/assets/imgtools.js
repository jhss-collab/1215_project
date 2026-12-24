/* 이미지 처리 도구 — 모두 브라우저 안에서 동작 (생성형 AI 없음)
 * 규격 맞춤(비율 유지), 색상 기준 배경 제거, 흰 외곽선, 용량 줄이기, 72dpi 기록, ZIP(무압축) 만들기
 */
(function () {
  'use strict';

  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const ctx2d = c => c.getContext('2d', { willReadFrequently: true });
  const toBlob = (c, type = 'image/png', q) => new Promise(r => c.toBlob(r, type, q));
  const yieldUI = () => new Promise(r => setTimeout(r, 0));

  async function loadBitmap(blob) {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
    catch (_) {
      return await new Promise((res, rej) => {
        const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = URL.createObjectURL(blob);
      });
    }
  }

  /* 업로드한 원본을 다루기 쉬운 크기(긴 변 1200px)로 줄여 PNG로 보관 */
  async function normalizeUpload(file, maxSide = 1200) {
    const bmp = await loadBitmap(file);
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
    const c = canvas(w, h); const x = ctx2d(c);
    x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    return { blob: await toBlob(c), w, h, origType: file.type, origName: file.name, origKB: Math.round(file.size / 1024) };
  }

  /* 종이 배경 지우기 (생성형 AI 아님, 색상 비교만)
   * 가장자리에서 시작해 종이 색을 따라 번지며 지운다. 선으로 닫힌 안쪽은 남는다.
   * 따라온 종이 색을 조금씩 갱신해 그림자가 져도 이어서 지우고, 작은 먼지를 없애고,
   * 밝은 종이면 그림 안쪽의 누런 종이색을 흰색으로 맞춘다. strength: 0(안 지움)~100
   * 워커에서도 그대로 쓰도록 바깥 변수를 쓰지 않는다. */
  function cut(image, strength) {
    const w = image.width, h = image.height, d = image.data, n = w * h;
    const bg = new Uint8Array(n), queue = new Int32Array(n);
    const around = i => { const x = i % w; return [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]; };
    let clear = 0;
    for (let i = 0; i < n; i++) if (d[i * 4 + 3] < 10) clear++;
    let removed = 0, color = null;
    if (clear > n * 0.02) {
      for (let i = 0; i < n; i++) bg[i] = d[i * 4 + 3] < 10 ? 1 : 0; // 이미 투명한 그림은 그대로
    } else if (strength > 0) {
      const edge = [];
      for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
      for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
      const paper = [0, 1, 2].map(k => edge.map(i => d[i * 4 + k]).sort((a, b) => a - b)[edge.length >> 1]);
      color = `rgb(${paper.join(',')})`;
      const limit = (10 + strength * 0.9) ** 2;
      const est = new Float32Array(n * 3);
      const far = (i, r, g, b) => (d[i * 4] - r) ** 2 + (d[i * 4 + 1] - g) ** 2 + (d[i * 4 + 2] - b) ** 2;
      let head = 0, tail = 0;
      for (const i of edge) {
        if (bg[i] || far(i, paper[0], paper[1], paper[2]) >= limit * 2) continue;
        bg[i] = 1; for (let k = 0; k < 3; k++) est[i * 3 + k] = d[i * 4 + k]; queue[tail++] = i;
      }
      while (head < tail) {
        const i = queue[head++], r = est[i * 3], g = est[i * 3 + 1], b = est[i * 3 + 2];
        for (const j of around(i)) {
          if (j < 0 || j >= n || bg[j] || far(j, r, g, b) >= limit) continue;
          bg[j] = 1;
          est[j * 3] = r * 0.95 + d[j * 4] * 0.05; est[j * 3 + 1] = g * 0.95 + d[j * 4 + 1] * 0.05; est[j * 3 + 2] = b * 0.95 + d[j * 4 + 2] * 0.05;
          queue[tail++] = j;
        }
      }
      // 작은 점과 먼지 제거
      const seen = bg.slice(), smallest = Math.max(30, n * 0.0002);
      for (let s = 0; s < n; s++) {
        if (seen[s]) continue;
        head = 0; tail = 0; queue[tail++] = s; seen[s] = 1;
        while (head < tail) for (const j of around(queue[head++])) if (j >= 0 && j < n && !seen[j]) { seen[j] = 1; queue[tail++] = j; }
        if (tail < smallest) for (let i = 0; i < tail; i++) bg[queue[i]] = 1;
      }
      // 밝은 종이면 그림 안쪽의 종이색을 흰색으로
      if (Math.min(...paper) > 110 && Math.max(...paper) - Math.min(...paper) < 50) {
        for (let i = 0; i < n; i++) {
          if (bg[i]) continue;
          const p = i * 4;
          for (let k = 0; k < 3; k++) d[p + k] = Math.min(255, (d[p + k] * 258) / paper[k]);
          if (Math.min(d[p], d[p + 1], d[p + 2]) > 222) d[p] = d[p + 1] = d[p + 2] = 255;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      if (bg[i]) { if (d[i * 4 + 3]) removed++; d[i * 4 + 3] = 0; continue; }
      if (around(i).some(j => j >= 0 && j < n && bg[j])) d[i * 4 + 3] = Math.min(d[i * 4 + 3], 140); // 가장자리 부드럽게
    }
    return { image, removed, color };
  }

  /* 계산은 워커(화면과 따로 도는 일꾼)에서. 안 되면 화면에서 직접 */
  let worker = null, seq = 0;
  function cutAsync(image, strength) {
    try {
      if (!worker) {
        const src = `${cut.toString()}\nonmessage = e => { const { id, image, strength } = e.data; const r = cut(image, strength); postMessage({ id, ...r }, [r.image.data.buffer]); };`;
        worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      }
    } catch (_) { worker = null; }
    if (!worker) return Promise.resolve(cut(image, strength));
    const w = worker, id = ++seq;
    return new Promise(resolve => {
      const done = () => { w.removeEventListener('message', onMsg); w.removeEventListener('error', onErr); };
      const onMsg = e => { if (e.data.id !== id) return; done(); resolve(e.data); };
      const onErr = () => { done(); worker = null; resolve(cut(image, strength)); };
      w.addEventListener('message', onMsg); w.addEventListener('error', onErr);
      w.postMessage({ id, image, strength }, [image.data.buffer]);
    });
  }

  function contentBox(imgData, alphaMin = 12) {
    const { data, width: w, height: h } = imgData;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > alphaMin) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return { x: 0, y: 0, w, h, empty: true };
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  /* 흰 외곽선: 그림 실루엣을 둘레로 찍은 뒤 원본을 위에 */
  function outline(src, r) {
    const c = canvas(src.width, src.height), x = ctx2d(c);
    const sil = canvas(src.width, src.height), sx = ctx2d(sil);
    sx.drawImage(src, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#fff'; sx.fillRect(0, 0, sil.width, sil.height);
    const steps = 16;
    for (let k = 0; k < steps; k++) { const a = (k / steps) * Math.PI * 2; x.drawImage(sil, Math.cos(a) * r, Math.sin(a) * r); }
    x.drawImage(src, 0, 0);
    return c;
  }

  /* 색 수를 줄여 PNG 용량을 낮춤 (bits: 채널당 비트 수) */
  function posterize(c, bits) {
    const x = ctx2d(c), d = x.getImageData(0, 0, c.width, c.height), a = d.data;
    const step = 256 >> bits, half = step >> 1;
    for (let i = 0; i < a.length; i += 4) {
      for (let k = 0; k < 3; k++) a[i + k] = Math.min(255, ((a[i + k] / step) | 0) * step + half);
      a[i + 3] = a[i + 3] < 16 ? 0 : a[i + 3] > 240 ? 255 : ((a[i + 3] / 32) | 0) * 32 + 16;
    }
    x.putImageData(d, 0, 0);
  }

  /* ---------- PNG에 72dpi(pHYs) 기록 ---------- */
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes, crc = 0xffffffff) { for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8); return crc; }
  const crcDone = c => (c ^ 0xffffffff) >>> 0;

  async function withDpi(blob, dpi = 72) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    // 이미 pHYs가 있으면 그대로
    for (let p = 8; p < buf.length - 8;) {
      const len = (buf[p] << 24 | buf[p + 1] << 16 | buf[p + 2] << 8 | buf[p + 3]) >>> 0;
      const type = String.fromCharCode(buf[p + 4], buf[p + 5], buf[p + 6], buf[p + 7]);
      if (type === 'pHYs') return blob;
      if (type === 'IDAT') break;
      p += 12 + len;
    }
    const ppm = Math.round(dpi / 0.0254);
    const chunk = new Uint8Array(21); const dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4); dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
    dv.setUint32(17, crcDone(crc32(chunk.subarray(4, 17))));
    const ihdrEnd = 8 + 25;
    const out = new Uint8Array(buf.length + 21);
    out.set(buf.subarray(0, ihdrEnd)); out.set(chunk, ihdrEnd); out.set(buf.subarray(ihdrEnd), ihdrEnd + 21);
    return new Blob([out], { type: 'image/png' });
  }

  async function readPngInfo(blob) {
    const b = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
    const sig = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => b[i] === v);
    if (!sig) return { png: false };
    const dv = new DataView(b.buffer);
    return { png: true, w: dv.getUint32(16), h: dv.getUint32(20), bitDepth: b[24], colorType: b[25] };
  }

  /* ---------- 한 장 변환 ---------- */
  /* opts: { size, maxKB, margin(0~0.3), removeBg, tolerance, outline(px at target) } */
  async function processOne(srcBlob, opts) {
    const bmp = await loadBitmap(srcBlob);
    const work = canvas(bmp.width, bmp.height), wx = ctx2d(work);
    wx.drawImage(bmp, 0, 0); bmp.close?.();
    let data = wx.getImageData(0, 0, work.width, work.height);
    let bgInfo = null;
    if (opts.removeBg) {
      const r = await cutAsync(data, opts.strength ?? opts.tolerance ?? 40);
      data = r.image; bgInfo = { removed: r.removed, color: r.color };
      wx.putImageData(data, 0, 0);
    }
    const box = contentBox(data);
    const S = opts.size, inner = Math.round(S * (1 - 2 * (opts.margin ?? 0.05)));
    const scale = Math.min(inner / box.w, inner / box.h);
    const dw = Math.max(1, Math.round(box.w * scale)), dh = Math.max(1, Math.round(box.h * scale));
    let out = canvas(S, S), ox = ctx2d(out);
    ox.imageSmoothingQuality = 'high';
    ox.drawImage(work, box.x, box.y, box.w, box.h, Math.round((S - dw) / 2), Math.round((S - dh) / 2), dw, dh);
    if (opts.outline) out = outline(out, opts.outline);

    let blob = await toBlob(out), reduced = 0;
    for (const bits of [6, 5, 4, 3]) {
      if (blob.size <= opts.maxKB * 1024) break;
      const c2 = canvas(S, S); ctx2d(c2).drawImage(out, 0, 0); posterize(c2, bits);
      blob = await toBlob(c2); reduced = bits;
    }
    blob = await withDpi(blob, 72);
    const analysis = analyze(ctx2d(out).getImageData(0, 0, S, S));
    return { blob, reduced, bgInfo, analysis, empty: !!box.empty };
  }

  /* 투명 배경·다크모드 가독성 분석 */
  function analyze(imgData) {
    const { data, width: w, height: h } = imgData;
    let transparent = 0, opaque = 0, edge = 0, darkEdge = 0, cornerOpaque = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, a = data[i + 3];
      if (a < 250) transparent++; if (a > 200) opaque++;
      if (a > 200) {
        const nb = (x > 0 && data[i - 1] < 40) || (x < w - 1 && data[i + 7] < 40) || (y > 0 && data[i - w * 4 + 3] < 40) || (y < h - 1 && data[i + w * 4 + 3] < 40);
        if (nb) { edge++; const L = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; if (L < 60) darkEdge++; }
      }
    }
    // 불투명 영역의 테두리가 거의 다 차 있으면 사각형 배경이 남은 것으로 본다
    const box = contentBox(imgData, 200);
    let per = 0, full = 0;
    if (!box.empty) {
      const op = (x, y) => data[(y * w + x) * 4 + 3] > 200;
      for (let x = box.x; x < box.x + box.w; x++) { per += 2; full += op(x, box.y) + op(x, box.y + box.h - 1); }
      for (let y = box.y; y < box.y + box.h; y++) { per += 2; full += op(box.x, y) + op(box.x + box.w - 1, y); }
      [[box.x, box.y], [box.x + box.w - 1, box.y], [box.x, box.y + box.h - 1], [box.x + box.w - 1, box.y + box.h - 1]].forEach(([x, y]) => { if (op(x, y)) cornerOpaque++; });
    }
    const rectBg = per > 0 && full / per > 0.9 && cornerOpaque >= 3;
    return { hasAlpha: transparent > 0 && !rectBg, rectBg, transparentRatio: transparent / (w * h), cornerOpaque, darkEdgeRatio: edge ? darkEdge / edge : 0 };
  }

  async function iconFrom(srcBlob, size, maxKB) {
    const bmp = await loadBitmap(srcBlob);
    let c = canvas(size, size), x = ctx2d(c);
    x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, size, size); bmp.close?.();
    let blob = await toBlob(c);
    for (const bits of [6, 5, 4, 3]) { if (blob.size <= maxKB * 1024) break; const c2 = canvas(size, size); ctx2d(c2).drawImage(c, 0, 0); posterize(c2, bits); blob = await toBlob(c2); }
    return withDpi(blob, 72);
  }

  /* ---------- ZIP (무압축 STORE, PNG는 이미 압축돼 있음) ---------- */
  async function makeZip(files /* [{name, blob}] */) {
    const enc = new TextEncoder();
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const parts = [], central = []; let offset = 0;
    for (const f of files) {
      const data = new Uint8Array(await f.blob.arrayBuffer());
      const name = enc.encode(f.name), crc = crcDone(crc32(data));
      const lh = new Uint8Array(30 + name.length), lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true);
      lv.setUint16(10, dosTime, true); lv.setUint16(12, dosDate, true); lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true);
      lh.set(name, 30);
      const ch = new Uint8Array(46 + name.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true); cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true); ch.set(name, 46);
      parts.push(lh, data); central.push(ch); offset += lh.length + data.length;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
  }

  window.ImgTools = { normalizeUpload, processOne, iconFrom, makeZip, readPngInfo, withDpi, yieldUI, cut, cutAsync, contentBox, crc32, crcDone };
})();
