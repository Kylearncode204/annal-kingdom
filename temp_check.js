
    (function () {
      /* =======================================================================
         ANNALS — Phase 1: The Land
         A living kingdom in a single file. Deterministic per seed.
         ======================================================================= */

      // ---------- 0. error surface ----------
      function fatal(msg) {
        const eb = document.getElementById('errbox');
        document.getElementById('errTxt').textContent = String(msg);
        eb.style.display = 'flex';
        document.getElementById('loading').classList.add('hidden');
      }
      let warnedOpaque = false;
      window.addEventListener('error', e => {
        if (window.__annalsReady) return;
        if (!e.message || e.message === 'Script error.') {
          if (!warnedOpaque) { console.warn('[ANNALS] opaque cross-origin error events suppressed'); warnedOpaque = true; }
          return;
        }
        fatal(e.message + '\n' + (e.filename || '') + ':' + (e.lineno || ''));
      });
      if (!window.THREE) { fatal('Three.js failed to load from CDN. Check the network and reload.'); return; }

      // ---------- 1. constants ----------
      const W_SIZE = 6000;            // world edge, meters
      const N = 512;                  // heightfield grid
      const CELL = W_SIZE / N;
      const RES = 384;                // terrain render mesh resolution
      const SEA_Y = 0;
      const CHUNKS = 6;               // tree chunk grid
      const SPEEDS = [0, 0.1, 1, 5, 30, 120];   // sim-days per real second

      // ---------- 2. rng ----------
      function xmur3(str) {
        let h = 1779033703 ^ str.length;
        for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; }
        return function () { h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return (h ^= h >>> 16) >>> 0; };
      }
      class RNG {
        constructor(s) {
          if (typeof s === 'string') { const h = xmur3(s); this.a = h(); this.b = h(); this.c = h(); this.d = h(); }
          else { this.a = s[0]; this.b = s[1]; this.c = s[2]; this.d = s[3]; }
        }
        next() {
          this.a >>>= 0; this.b >>>= 0; this.c >>>= 0; this.d >>>= 0;
          let t = (this.a + this.b) | 0;
          this.a = this.b ^ this.b >>> 9; this.b = this.c + (this.c << 3) | 0; this.c = (this.c << 21 | this.c >>> 11);
          this.d = this.d + 1 | 0; t = t + this.d | 0; this.c = this.c + t | 0;
          return (t >>> 0) / 4294967296;
        }
      }
      function makeStream(s) {
        const rng = new RNG(s);
        const fn = () => rng.next();
        fn.getState = () => [rng.a, rng.b, rng.c, rng.d];
        fn.setState = (st) => { rng.a = st[0]; rng.b = st[1]; rng.c = st[2]; rng.d = st[3]; };
        return fn;
      }
      const rr = (r, a, b) => a + r() * (b - a);
      const ri = (r, a, b) => Math.floor(a + r() * (b - a + 1));
      const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
      const chance = (r, p) => r() < p;

      // ---------- 3. math helpers ----------
      const clamp = (x, a, b) => x < a ? a : (x > b ? b : x);
      const clamp01 = x => x < 0 ? 0 : (x > 1 ? 1 : x);
      const lerp = (a, b, t) => a + (b - a) * t;
      const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
      const dist2d = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
      function lerpHex(h1, h2, t, out) { // hex ints -> {r,g,b} 0..1
        const r1 = (h1 >> 16 & 255) / 255, g1 = (h1 >> 8 & 255) / 255, b1 = (h1 & 255) / 255;
        const r2 = (h2 >> 16 & 255) / 255, g2 = (h2 >> 8 & 255) / 255, b2 = (h2 & 255) / 255;
        out.r = lerp(r1, r2, t); out.g = lerp(g1, g2, t); out.b = lerp(b1, b2, t); return out;
      }
      function hexRGB(h) { return [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255]; }
      function ord(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

      // ---------- 4. perlin ----------
      function makePerlin(rng) {
        const perm = new Uint8Array(512);
        const p = []; for (let i = 0; i < 256; i++) p.push(i);
        for (let i = 255; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
        for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
        const GX = [1, -1, 0, 0, 0.7071, -0.7071, 0.7071, -0.7071], GZ = [0, 0, 1, -1, 0.7071, 0.7071, -0.7071, -0.7071];
        function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
        function n2(x, y) {
          const X = Math.floor(x), Y = Math.floor(y);
          const xf = x - X, yf = y - Y, xi = X & 255, yi = Y & 255;
          const aa = perm[perm[xi] + yi] & 7, ba = perm[perm[xi + 1] + yi] & 7, ab = perm[perm[xi] + yi + 1] & 7, bb = perm[perm[xi + 1] + yi + 1] & 7;
          const u = fade(xf), v = fade(yf);
          const n00 = GX[aa] * xf + GZ[aa] * yf, n10 = GX[ba] * (xf - 1) + GZ[ba] * yf;
          const n01 = GX[ab] * xf + GZ[ab] * (yf - 1), n11 = GX[bb] * (xf - 1) + GZ[bb] * (yf - 1);
          return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v); // ~[-0.71,0.71]
        }
        function fbm(x, y, oct, lac, gain) {
          lac = lac || 2; gain = gain || 0.5;
          let a = 0, amp = 1, f = 1, norm = 0;
          for (let i = 0; i < oct; i++) { a += n2(x * f, y * f) * amp; norm += amp; amp *= gain; f *= lac; }
          return a / norm * 1.4; // ~[-1,1]
        }
        return { n2, fbm };
      }

      // ---------- 5. names ----------
      const NAME = (() => {
        const on = ['Vael', 'Oster', 'Har', 'Wynd', 'Cael', 'Mor', 'Eld', 'Bran', 'Fen', 'Gal', 'Thren', 'Ash', 'Cor', 'Loth', 'Myr', 'Stane', 'Ald', 'Ber', 'Kes', 'Dun', 'Hol', 'Wes', 'Nor', 'Sel', 'Tar', 'Rav', 'Gled', 'Ael', 'Byr', 'Cal'];
        const mid = ['', '', '', 'en', 'er', 'el', 'or', 'in', 'an', 'wick'];
        const sufCap = ['mere', 'holt', 'caster', 'garde', 'haven', 'march'];
        const suf = ['ford', 'mere', 'holt', 'wyck', 'dale', 'brook', 'field', 'moor', 'tor', 'bourne', 'stead', 'cliffe', 'ham', 'worth', 'by', 'thorpe', 'well', 'den'];
        const riverPre = ['Silver', 'Grey', 'Swift', 'Still', 'Black', 'White', 'Elder', 'Cold', 'Reed', 'Stone'];
        const riverSuf = ['water', 'run', 'flow', 'beck', 'stream'];
        return {
          place(r, grand) {
            let n;
            let guard = 0;
            do {
              n = pick(r, on) + pick(r, mid) + pick(r, grand ? sufCap : suf);
              guard++;
            } while (NAME.used.has(n) && guard < 40);
            NAME.used.add(n);
            return n.charAt(0).toUpperCase() + n.slice(1);
          },
          river(r) { return 'The ' + pick(r, riverPre) + pick(r, riverSuf); },
          peak(r) { return pick(r, ['Mount ', 'High ', 'Old ']) + pick(r, on) + pick(r, ['tor', 'fell', 'crag', 'horn']); },
          used: new Set()
        };
      })();

      // ---------- 6. palettes ----------
      const PAL = {
        meadow: [0x7c9b52, 0x8ea963],
        meadowDry: [0xa9a55e, 0xb3a765],
        forestFloor: [0x64824a, 0x729052],
        pineFloor: [0x546e41, 0x5f7a49],
        rock: [0x8a8276, 0x9c968b],
        cliff: [0x746c62, 0x847b70],
        peakRock: [0xa9a49b, 0xbdb9b2],
        marsh: [0x6c7e4d, 0x77894f],
        sand: [0xd3c091, 0xc7b384],
        trample: [0x9a8a62, 0xa4926c],
        crops: [0xc2a24e, 0x86a44c, 0x9b8a5a, 0xb3944e, 0x7fa14b],
        cropAut: [0xb08c48, 0xa3823f],
        autMeadow: [0xa3924e, 0xab9550],
        autForest: [0x9a6c34, 0xb07c3a],
        roadDirt: [0x8d6f45, 0x99804f],
        roadCobble: [0x878071, 0x93897a],
        bridge: 0x9a9184,
        // buildings
        plaster: 0xeee3c8, plaster2: 0xe2d5b2, wattle: 0xd2c09c, stoneWall: 0xb5ab99, stoneWall2: 0xa79e90,
        timber: 0x5f4632, soot: 0x8a7d6e,
        thatch: 0xc2a05e, thatch2: 0xb08f4e, shingle: 0x96684e, shingle2: 0xa27458, slate: 0x74808f, slate2: 0x687484,
        keepStone: 0xa09a90, wallStone: 0x8f887c,
        door: 0x4a3826, window: 0x2f2b26,
        canopyA: [0xb34e42, 0x4e6fa3, 0x6f8f4a, 0x8a5d9e, 0xb3893a],
        canopyB: 0xe8dcc0,
        // trees
        decLo: 0x41682b, decHi: 0x83b04c, decAutLo: 0xa5652c, decAutHi: 0xc9913f,
        pineLo: 0x2c5236, pineHi: 0x4d7a49, trunk: 0x6b4a32, trunkB: 0x7d5a3e,
        water: { deep: 0x3a7c93, shallow: 0x74c0c4, night: 0x101f2e }
      };

      // ---------- 7. shared shader uniforms ----------
      const SH = {
        uAutumn: { value: 0 }, uSpring: { value: 0 }, uSnow: { value: 0 },
        uNightG: { value: 0 }, uTimeG: { value: 0 }, uDry: { value: 0 }, uWet: { value: 0 }
      };
      function patchWorldMaterial(mat) {
        mat.onBeforeCompile = function (sh) {
          sh.uniforms.uAutumn = SH.uAutumn; sh.uniforms.uSpring = SH.uSpring; sh.uniforms.uSnow = SH.uSnow;
          sh.uniforms.uNightG = SH.uNightG; sh.uniforms.uTimeG = SH.uTimeG;
          sh.uniforms.uDry = SH.uDry; sh.uniforms.uWetG = SH.uWet;
          sh.vertexShader = 'attribute float aGlow;\nattribute vec3 aAut;\nuniform float uAutumn;\nuniform float uSpring;\nuniform float uSnow;\nuniform float uDry;\nvarying float vGlow;\nvarying vec3 vWPos;\n' +
            sh.vertexShader
              .replace('#include <color_vertex>', '#include <color_vertex>\n' +
                'float autM = step(0.002, aAut.r + aAut.g + aAut.b);\n' +
                'vColor = mix(vColor, aAut, uAutumn * autM);\n' +
                'vColor = mix(vColor, vColor * vec3(0.99, 1.05, 0.90), uSpring * 0.45);\n' +
                'vColor = mix(vColor, vColor * vec3(1.08, 0.97, 0.5), uDry * autM * 0.8);\n')
              .replace('#include <project_vertex>', '#include <project_vertex>\n' +
                'vGlow = aGlow;\n' +
                'vec4 awp = vec4(transformed, 1.0);\n' +
                '#ifdef USE_INSTANCING\n awp = instanceMatrix * awp;\n#endif\n' +
                'awp = modelMatrix * awp;\n' +
                'vWPos = awp.xyz;\n' +
                'vec3 wN = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);\n' +
                'float snowM = uSnow * smoothstep(0.42, 0.78, wN.y) * clamp(0.58 + awp.y / 1400.0, 0.0, 1.0);\n' +
                'vColor = mix(vColor, vec3(0.92, 0.94, 0.985), snowM);\n');
          sh.fragmentShader = 'uniform float uNightG;\nuniform float uTimeG;\nuniform float uWetG;\nvarying float vGlow;\nvarying vec3 vWPos;\n' +
            'float ah21(vec2 p){ p = fract(p*vec2(0.1031,0.1030)); p += dot(p, p.yx+33.33); return fract((p.x+p.y)*p.x); }\n' +
            'float avn2(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);\n' +
            '  return mix(mix(ah21(i), ah21(i+vec2(1.0,0.0)), f.x), mix(ah21(i+vec2(0.0,1.0)), ah21(i+vec2(1.0,1.0)), f.x), f.y); }\n' +
            sh.fragmentShader
              .replace('#include <color_fragment>', '#include <color_fragment>\n' +
                'float mot = avn2(vWPos.xz*0.65)*0.5 + avn2(vWPos.xz*0.16)*0.5;\n' +
                'diffuseColor.rgb *= (0.87 + 0.24*mot) * (1.0 - uWetG*0.16);\n')
              .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' +
                'if (vGlow > 0.01) {\n' +
                '  float flick = 0.8 + 0.2 * sin(uTimeG * 2.3 + vGlow * 47.0);\n' +
                '  totalEmissiveRadiance += vec3(1.0, 0.70, 0.38) * (uNightG * flick * 1.35);\n' +
                '}\n');
        };
        mat.customProgramCacheKey = function () { return 'annals-world'; };
        return mat;
      }

      // ---------- 8. GeoBuilder: triangle-soup with vertex colors ----------
      function GB() { return { p: [], c: [], g: [], a: [] }; }
      function gbTri(gb, ax, ay, az, bx, by, bz, cx, cy, cz, col, glow, aut) {
        gb.p.push(ax, ay, az, bx, by, bz, cx, cy, cz);
        const r = col[0], g = col[1], b = col[2];
        gb.c.push(r, g, b, r, g, b, r, g, b);
        glow = glow || 0;
        gb.g.push(glow, glow, glow);
        if (aut) gb.a.push(aut[0], aut[1], aut[2], aut[0], aut[1], aut[2], aut[0], aut[1], aut[2]);
        else gb.a.push(0, 0, 0, 0, 0, 0, 0, 0, 0);
      }
      function gbQuad(gb, a, b, c, d, col, glow, aut) { // 4 [x,y,z] arrays, CCW from outside
        gbTri(gb, a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], col, glow, aut);
        gbTri(gb, a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], col, glow, aut);
      }
      function shade(col, f) { return [col[0] * f, col[1] * f, col[2] * f]; }
      function jit(rng, col, amt) { const f = 1 + (rng() * 2 - 1) * amt; return [clamp01(col[0] * f), clamp01(col[1] * f), clamp01(col[2] * f)]; }

      // axis-aligned box in local space (rotate later via append)
      function gbBox(gb, cx, y0, cz, sx, sy, sz, colSide, colTop, opts) {
        opts = opts || {};
        const x0 = cx - sx / 2, x1 = cx + sx / 2, z0 = cz - sz / 2, z1 = cz + sz / 2, y1 = y0 + sy;
        const cS = colSide, cT = colTop || colSide;
        gbQuad(gb, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], cS);            // +z
        gbQuad(gb, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], shade(cS, 0.95));// -z
        gbQuad(gb, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], shade(cS, 0.97));// +x
        gbQuad(gb, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], shade(cS, 0.91));// -x
        gbQuad(gb, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], cT);            // top
        if (opts.bottom) gbQuad(gb, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], shade(cS, 0.7));
      }
      // gable roof: ridge along z axis
      function gbGableRoof(gb, cx, y0, cz, sx, sz, rh, colRoof, colGable, over) {
        over = over === undefined ? 0.36 : over;
        const x0 = cx - sx / 2 - over, x1 = cx + sx / 2 + over, z0 = cz - sz / 2 - over, z1 = cz + sz / 2 + over;
        const yr = y0 + rh, gx0 = cx - sx / 2, gx1 = cx + sx / 2, gz0 = cz - sz / 2, gz1 = cz + sz / 2;
        gbQuad(gb, [x0, y0, z1], [cx, yr, z1], [cx, yr, z0], [x0, y0, z0], shade(colRoof, 0.94)); // west slope
        gbQuad(gb, [cx, yr, z1], [x1, y0, z1], [x1, y0, z0], [cx, yr, z0], colRoof);             // east slope
        gbTri(gb, gx0, y0, gz1, gx1, y0, gz1, cx, yr, gz1, colGable);                        // +z gable
        gbTri(gb, gx1, y0, gz0, gx0, y0, gz0, cx, yr, gz0, shade(colGable, 0.9));             // -z gable
        // thin underside strips of the overhang read as eaves shadow
        gbQuad(gb, [x0, y0, z0], [x0, y0, z1], [gx0, y0, gz1], [gx0, y0, gz0], shade(colRoof, 0.55));
        gbQuad(gb, [x1, y0, z1], [x1, y0, z0], [gx1, y0, gz0], [gx1, y0, gz1], shade(colRoof, 0.55));
      }
      function gbPyramidRoof(gb, cx, y0, cz, sx, sz, rh, col, over) {
        over = over === undefined ? 0.3 : over;
        const x0 = cx - sx / 2 - over, x1 = cx + sx / 2 + over, z0 = cz - sz / 2 - over, z1 = cz + sz / 2 + over, yr = y0 + rh;
        gbTri(gb, x0, y0, z1, x1, y0, z1, cx, yr, cz, col);
        gbTri(gb, x1, y0, z1, x1, y0, z0, cx, yr, cz, shade(col, 0.95));
        gbTri(gb, x1, y0, z0, x0, y0, z0, cx, yr, cz, shade(col, 0.88));
        gbTri(gb, x0, y0, z0, x0, y0, z1, cx, yr, cz, shade(col, 0.92));
      }
      function gbCylinder(gb, cx, y0, cz, r, h, seg, col, colTop) {
        let px = cx + r, pz = cz;
        for (let i = 1; i <= seg; i++) {
          const a = i / seg * Math.PI * 2;
          const nx = cx + Math.cos(a) * r, nz = cz + Math.sin(a) * r;
          const f = 0.86 + 0.14 * Math.max(0, Math.cos(a - 0.6));
          gbQuad(gb, [nx, y0, nz], [px, y0, pz], [px, y0 + h, pz], [nx, y0 + h, nz], shade(col, f));
          if (colTop) gbTri(gb, nx, y0 + h, nz, px, y0 + h, pz, cx, y0 + h, cz, colTop);
          px = nx; pz = nz;
        }
      }
      function gbCone(gb, cx, y0, cz, r, h, seg, col) {
        let px = cx + r, pz = cz;
        for (let i = 1; i <= seg; i++) {
          const a = i / seg * Math.PI * 2;
          const nx = cx + Math.cos(a) * r, nz = cz + Math.sin(a) * r;
          const f = 0.86 + 0.14 * Math.max(0, Math.cos(a - 0.6));
          gbTri(gb, nx, y0, nz, px, y0, pz, cx, y0 + h, cz, shade(col, f));
          px = nx; pz = nz;
        }
      }
      // window quad on a wall plane facing +z in local coords (caller pre-positions)
      function gbWindow(gb, x, y, z, w, h, nx, nz, glowPhase) {
        // nx,nz: outward normal (axis aligned); build quad slightly off the wall
        const hw = w / 2, hh = h / 2, o = 0.045;
        const col = hexRGB(PAL.window);
        if (Math.abs(nz) > 0.5) {
          const zz = z + nz * o, s = nz > 0 ? 1 : -1;
          gbQuad(gb, [x - hw * s, y - hh, zz], [x + hw * s, y - hh, zz], [x + hw * s, y + hh, zz], [x - hw * s, y + hh, zz], col, glowPhase);
        } else {
          const xx = x + nx * o, s = nx > 0 ? 1 : -1;
          gbQuad(gb, [xx, y - hh, z + hw * s], [xx, y - hh, z - hw * s], [xx, y + hh, z - hw * s], [xx, y + hh, z + hw * s], col, glowPhase);
        }
      }
      // append src GB into dst with rotation ry, translation, scale
      function gbAppend(dst, src, x, y, z, ry, s) {
        s = s || 1;
        const cs = Math.cos(ry), sn = Math.sin(ry);
        const P = src.p;
        for (let i = 0; i < P.length; i += 3) {
          const px = P[i] * s, py = P[i + 1] * s, pz = P[i + 2] * s;
          dst.p.push(px * cs + pz * sn + x, py + y, -px * sn + pz * cs + z);
        }
        for (let i = 0; i < src.c.length; i++) dst.c.push(src.c[i]);
        for (let i = 0; i < src.g.length; i++) dst.g.push(src.g[i]);
        for (let i = 0; i < src.a.length; i++) dst.a.push(src.a[i]);
      }
      function gbToGeometry(gb) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(gb.p, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(gb.c, 3));
        g.setAttribute('aGlow', new THREE.Float32BufferAttribute(gb.g, 1));
        g.setAttribute('aAut', new THREE.Float32BufferAttribute(gb.a, 3));
        g.computeVertexNormals();
        return g;
      }

      /* =======================================================================
         WORLDGEN
         ======================================================================= */
      let W = null;   // the world

      function idx(ix, iz) { return iz * N + ix; }
      function gridToWorld(i) { return (i / (N - 1) - 0.5) * W_SIZE; }
      function worldToGrid(x) { return clamp((x / W_SIZE + 0.5) * (N - 1), 0, N - 1); }

      function hAt(x, z) {
        const H = W.H;
        const gx = clamp((x / W_SIZE + 0.5) * (N - 1), 0, N - 1.002);
        const gz = clamp((z / W_SIZE + 0.5) * (N - 1), 0, N - 1.002);
        const ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz;
        const i = iz * N + ix;
        const a = H[i], b = H[i + 1], c = H[i + N], d = H[i + N + 1];
        return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
      }
      function slopeAt(x, z) {
        const e = 8;
        return Math.hypot(hAt(x + e, z) - hAt(x - e, z), hAt(x, z + e) - hAt(x, z - e)) / (2 * e);
      }

      // ----- terrain -----
      function genTerrain() {
        const R = W.rng.gen, P = W.noise;
        const H = new Float32Array(N * N);
        // mountain spine: a segment through the map, offset from center
        const ang = rr(R, 0, Math.PI);
        const offD = rr(R, 900, 1650) * (chance(R, 0.5) ? 1 : -1);
        const perp = [Math.cos(ang + Math.PI / 2), Math.sin(ang + Math.PI / 2)];
        const scx = perp[0] * offD, scz = perp[1] * offD;
        const dx = Math.cos(ang), dz = Math.sin(ang);
        const ax = scx - dx * 4200, az = scz - dz * 4200, bx = scx + dx * 4200, bz = scz + dz * 4200;
        W.spine = { ax, az, bx, bz };
        // coast on the far side from the spine (40% of seeds)
        W.hasCoast = chance(R, 0.42);
        // pick edge most opposite the spine center
        let coastEdge = 0; // 0:-x 1:+x 2:-z 3:+z
        if (Math.abs(scx) > Math.abs(scz)) coastEdge = scx > 0 ? 0 : 1;
        else coastEdge = scz > 0 ? 2 : 3;
        W.coastEdge = coastEdge;
        const wo1 = rr(R, 0, 100), wo2 = rr(R, 0, 100), wo3 = rr(R, 0, 100);
        const mHeight = rr(R, 760, 1050);
        const climate = rr(R, -0.08, 0.12);  // seed personality: dry .. lush
        W.climate = climate;

        for (let iz = 0; iz < N; iz++) {
          const z = gridToWorld(iz);
          for (let ix = 0; ix < N; ix++) {
            const x = gridToWorld(ix);
            // domain warp
            const wx = x + 700 * P.fbm(x * 0.00055 + wo1, z * 0.00055 + wo1, 3);
            const wz = z + 700 * P.fbm(x * 0.00055 + wo2, z * 0.00055 + wo2, 3);
            let base = P.fbm(wx * 0.00042 + wo3, wz * 0.00042 + wo3, 5);
            base = Math.sign(base) * Math.pow(Math.abs(base), 1.25);
            let h = 74 + base * 88;
            // spine ridge
            const t = clamp(((x - ax) * dx + (z - az) * dz) / 8400, 0, 1);
            const px = ax + dx * 8400 * t, pz = az + dz * 8400 * t;
            const d = Math.hypot(x - px, z - pz);
            const rid = Math.exp(-(d * d) / (2 * 820 * 820));
            const along = 0.62 + 0.38 * P.fbm(t * 7.5 + wo1, wo2, 3);
            h += rid * mHeight * along;
            // foothills
            h += Math.exp(-(d * d) / (2 * 1900 * 1900)) * 130 * (0.5 + 0.5 * P.fbm(x * 0.001 + wo2, z * 0.001 + wo3, 3));
            // coast drop
            if (W.hasCoast) {
              let ed;
              if (coastEdge === 0) ed = x + W_SIZE / 2;
              else if (coastEdge === 1) ed = W_SIZE / 2 - x;
              else if (coastEdge === 2) ed = z + W_SIZE / 2;
              else ed = W_SIZE / 2 - z;
              const shoreN = 180 * P.fbm(x * 0.0011 + wo3, z * 0.0011 + wo1, 3);
              const cd = smooth(1 - clamp((ed + shoreN) / 1350, 0, 1));
              h = lerp(h, -46, cd);
            }
            H[idx(ix, iz)] = h;
          }
        }
        // keep inland ground from dipping under sea level
        if (W.hasCoast) {
          for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
            const i = idx(ix, iz);
            const x = gridToWorld(ix), z = gridToWorld(iz);
            let ed;
            if (coastEdge === 0) ed = x + W_SIZE / 2; else if (coastEdge === 1) ed = W_SIZE / 2 - x;
            else if (coastEdge === 2) ed = z + W_SIZE / 2; else ed = W_SIZE / 2 - z;
            if (ed > 1700 && H[i] < 5) H[i] = 5 + (5 - H[i]) * 0.3;
          }
        } else {
          for (let i = 0; i < N * N; i++) if (H[i] < 6) H[i] = 6 + (6 - H[i]) * 0.25;
        }
        W.H = H;
      }

      // ----- hydrology -----
      function stampPondAt(ix, iz, lvl) {
        // a terminal mere for rivers that die on the flats — better than a loop
        const cells = [];
        const r = 4;
        for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dz * dz > r * r) continue;
          const nx = ix + dx, nz = iz + dz;
          if (nx < 1 || nx >= N - 1 || nz < 1 || nz >= N - 1) continue;
          cells.push(idx(nx, nz));
        }
        if (cells.length) W.lakes.push({ cells, level: lvl + 0.4 });
      }
      function riverWalk(sx, sz, riverCells, isMain) {
        const H = W.H, R = W.rng.gen;
        const pts = [];
        let ix = Math.round(worldToGrid(sx)), iz = Math.round(worldToGrid(sz));
        const visited = new Set();
        let guard = 0, lakesMade = 0, walkWater = Infinity, flatSteps = 0, pdx = 0, pdz = 0;
        let lastAng = null, turnSum = 0;
        const turns = [];
        while (guard++ < 6000) {
          const i = idx(ix, iz);
          if (riverCells.has(i) && pts.length > 4) { pts.push({ ix, iz, merge: true }); break; } // joined another river
          pts.push({ ix, iz });
          visited.add(i);
          walkWater = Math.min(walkWater, H[i] - 0.9);
          if (H[i] <= SEA_Y + 0.5) break;                      // reached sea
          if (ix <= 1 || ix >= N - 2 || iz <= 1 || iz >= N - 2) break;           // map edge
          // steepest descent among 8 neighbors, with momentum so the flats
          // don't dissolve into loops, and no doubling straight back
          let best = -1, bestH = Infinity;
          for (let d = 0; d < 8; d++) {
            const ddx = [1, -1, 0, 0, 1, 1, -1, -1][d], ddz = [0, 0, 1, -1, 1, -1, 1, -1][d];
            const ni = idx(ix + ddx, iz + ddz);
            if (visited.has(ni) && !riverCells.has(ni)) continue;
            const il = 1 / Math.hypot(ddx, ddz);
            const dirDot = (ddx * pdx + ddz * pdz) * il;
            if (dirDot < -0.85 && (pdx !== 0 || pdz !== 0)) continue;
            const hh = H[ni] + rr(R, -0.15, 0.15) - dirDot * 0.45;
            if (hh < bestH) { bestH = hh; best = d; }
          }
          if (best < 0) { stampPondAt(ix, iz, walkWater); break; }
          const bdx = [1, -1, 0, 0, 1, 1, -1, -1][best], bdz = [0, 0, 1, -1, 1, -1, 1, -1][best];
          const nx = ix + bdx, nz = iz + bdz;
          const bil = 1 / Math.hypot(bdx, bdz);
          pdx = bdx * bil; pdz = bdz * bil;
          // a river that keeps turning the same way is circling a basin — end it in a mere
          const ang = Math.atan2(bdz, bdx);
          if (lastAng !== null) {
            let dA = ang - lastAng;
            while (dA > Math.PI) dA -= 2 * Math.PI;
            while (dA < -Math.PI) dA += 2 * Math.PI;
            turns.push(dA); turnSum += dA;
            if (turns.length > 40) turnSum -= turns.shift();
            if (Math.abs(turnSum) > 3.75) { stampPondAt(ix, iz, walkWater); break; }
          }
          lastAng = ang;
          if (H[idx(nx, nz)] >= H[i] - 0.02) {
            // cut through only while the rise stays near the current water level —
            // and never wander the flats for long, or the river draws loops
            if (H[idx(nx, nz)] < walkWater + 3.2) {
              if (++flatSteps > 22) { stampPondAt(ix, iz, walkWater); break; }
              ix = nx; iz = nz; continue;
            }
            if (lakesMade >= 3) { stampPondAt(ix, iz, walkWater); break; }
            const lake = floodLake(ix, iz);
            if (!lake) { stampPondAt(ix, iz, walkWater); break; }
            lakesMade++;
            flatSteps = 0;
            lastAng = null; turnSum = 0; turns.length = 0;
            W.lakes.push(lake);
            ix = lake.spill.ix; iz = lake.spill.iz;
            lake.cells.forEach(ci => visited.add(ci));
            continue;
          }
          flatSteps = 0;
          ix = nx; iz = nz;
        }
        return pts;
      }
      function floodLake(six, siz) {
        const H = W.H;
        const heap = [[H[idx(six, siz)], six, siz]];
        const inSet = new Set([idx(six, siz)]);
        const cells = [];
        let level = H[idx(six, siz)];
        let guard = 0;
        while (heap.length && guard++ < 2600) {
          // pull lowest frontier cell
          let bi = 0;
          for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[bi][0]) bi = i;
          const [h, ix, iz] = heap.splice(bi, 1)[0];
          if (h < level - 0.01 && cells.length > 3) {
            // found the spill point
            return { cells, level: level + 0.4, spill: { ix, iz } };
          }
          level = Math.max(level, h);
          cells.push(idx(ix, iz));
          for (let d = 0; d < 4; d++) {
            const nx = ix + [1, -1, 0, 0][d], nz = iz + [0, 0, 1, -1][d];
            if (nx < 1 || nx >= N - 1 || nz < 1 || nz >= N - 1) return null;
            const ni = idx(nx, nz);
            if (inSet.has(ni)) continue;
            inSet.add(ni);
            heap.push([H[ni], nx, nz]);
          }
        }
        return null;
      }
      function genHydrology() {
        const H = W.H, R = W.rng.gen;
        W.lakes = []; W.rivers = [];
        W.waterMask = new Uint8Array(N * N);   // 1 river, 2 lake, 3 sea
        const riverCells = new Set();
        // sources: high points near the spine
        const nSrc = ri(R, 3, 5);
        const walks = [];
        for (let s = 0; s < nSrc; s++) {
          const t = rr(R, 0.18, 0.82);
          const jx = rr(R, -500, 500), jz = rr(R, -500, 500);
          const sx = clamp(W.spine.ax + (W.spine.bx - W.spine.ax) * t + jx, -2700, 2700);
          const sz = clamp(W.spine.az + (W.spine.bz - W.spine.az) * t + jz, -2700, 2700);
          const pts = riverWalk(sx, sz, riverCells);
          if (pts.length > 30) {
            walks.push(pts);
            pts.forEach(p => riverCells.add(idx(p.ix, p.iz)));
          }
        }
        walks.sort((a, b) => b.length - a.length);
        // carve and record polylines — banks are read from the PRISTINE heightfield,
        // otherwise each point's brush lowers the next point's bank and the river
        // ratchets itself into a canyon
        const H0 = W.H.slice();
        walks.forEach((pts, wi) => {
          const main = wi === 0;
          const poly = [];
          let waterY = Infinity;
          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            const x = gridToWorld(p.ix), z = gridToWorld(p.iz);
            const prog = i / Math.max(1, pts.length - 1);
            const wBase = main ? 8 + 22 * Math.sqrt(prog) : 5 + 11 * Math.sqrt(prog);
            const bank = H0[idx(p.ix, p.iz)];
            waterY = Math.min(waterY, bank - 0.9);
            if (waterY < SEA_Y + 0.35) waterY = SEA_Y + 0.35;
            poly.push({ x, z, w: wBase, y: waterY });
            // carve channel
            const rad = Math.ceil(wBase / CELL) + 1;
            for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
              const nx = p.ix + dx, nz = p.iz + dz;
              if (nx < 0 || nx >= N || nz < 0 || nz >= N) continue;
              const d = Math.hypot(dx, dz) * CELL;
              const ni = idx(nx, nz);
              if (d < wBase * 0.5) {
                const depth = 1.6 + wBase * 0.042;
                W.H[ni] = Math.min(W.H[ni], waterY - depth * (1 - d / (wBase * 0.5)) * 1.0 - 0.4);
                W.waterMask[ni] = Math.max(W.waterMask[ni], 1);
              } else if (d < wBase * 1.4) {
                // soften banks into a gentle valley
                const f = smooth(1 - (d - wBase * 0.5) / (wBase * 0.9));
                W.H[ni] = lerp(W.H[ni], Math.max(waterY + 0.7, W.H[ni] - 3), f * 0.5);
              }
            }
          }
          W.rivers.push({ pts: poly, main });
        });
        // lakes: flatten beds, mark mask
        W.lakes.forEach(lake => {
          lake.cells.forEach(ci => {
            W.H[ci] = Math.min(W.H[ci], lake.level - 2.6);
            W.waterMask[ci] = 2;
          });
        });
        // sea mask
        if (W.hasCoast) {
          for (let i = 0; i < N * N; i++) if (W.H[i] < SEA_Y) W.waterMask[i] = 3;
        }
        // name the biggest river & peak
        W.riverName = walks.length ? NAME.river(R) : null;
        let pkI = 0, pkH = -1;
        for (let i = 0; i < N * N; i++) if (W.H[i] > pkH) { pkH = W.H[i]; pkI = i; }
        W.peak = { x: gridToWorld(pkI % N), z: gridToWorld((pkI / N) | 0), h: pkH, name: NAME.peak(R) };
      }

      // ----- biomes -----
      function genBiomes() {
        const R = W.rng.gen, P = W.noise, H = W.H;
        const M = new Float32Array(N * N);   // moisture
        const B = new Uint8Array(N * N);     // 0 meadow 1 farm 2 forest 3 pine 4 rock 5 marsh 6 sand 7 water
        const wo = rr(R, 0, 100);
        // distance-to-water via BFS from water cells (grid steps)
        const distW = new Float32Array(N * N).fill(1e9);
        const q = [];
        for (let i = 0; i < N * N; i++) if (W.waterMask[i]) { distW[i] = 0; q.push(i); }
        let qi = 0;
        while (qi < q.length) {
          const i = q[qi++];
          const ix = i % N, iz = (i / N) | 0, d = distW[i];
          for (let k = 0; k < 4; k++) {
            const nx = ix + [1, -1, 0, 0][k], nz = iz + [0, 0, 1, -1][k];
            if (nx < 0 || nx >= N || nz < 0 || nz >= N) continue;
            const ni = idx(nx, nz);
            if (distW[ni] > d + 1) { distW[ni] = d + 1; q.push(ni); }
          }
        }
        W.distWater = distW;
        for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
          const i = idx(ix, iz);
          const x = gridToWorld(ix), z = gridToWorld(iz);
          const h = H[i];
          let m = 0.5 + 0.5 * P.fbm(x * 0.0011 + wo, z * 0.0011 + wo, 4) + W.climate;
          m += clamp01(1 - distW[i] * CELL / 260) * 0.15;
          m -= Math.max(0, (h - 360) / 750) * 0.35;
          m = clamp01(m);
          M[i] = m;
          if (W.waterMask[i]) { B[i] = 7; continue; }
          const sl = gridSlope(ix, iz);
          if (W.hasCoast && h < 3.2 && distW[i] * CELL < 90) { B[i] = 6; continue; }             // sand
          if (h > 620 || sl > 0.85) { B[i] = 4; continue; }                                     // rock
          if (h < 14 && m > 0.74 && sl < 0.1 && distW[i] * CELL < 240) { B[i] = 5; continue; }    // marsh
          if (h > 350 && m > 0.34) { B[i] = 3; continue; }                                      // pine upland
          if (m > 0.62) { B[i] = 2; continue; }                                                 // forest
          if (sl < 0.16 && m > 0.42 && h < 260) { B[i] = 1; continue; }                         // farm-suitable
          B[i] = 0;                                                                            // meadow
        }
        W.M = M; W.B = B;
      }
      function gridSlope(ix, iz) {
        const H = W.H;
        const x0 = Math.max(0, ix - 1), x1 = Math.min(N - 1, ix + 1);
        const z0 = Math.max(0, iz - 1), z1 = Math.min(N - 1, iz + 1);
        return Math.hypot(H[idx(x1, iz)] - H[idx(x0, iz)], H[idx(ix, z1)] - H[idx(ix, z0)]) / ((x1 - x0) * CELL);
      }

      // ----- settlements -----
      function genSettlements() {
        const R = W.rng.gen;
        const S = 24; // score grid step (cells)
        const cands = [];
        for (let iz = 8; iz < N - 8; iz += 4) for (let ix = 8; ix < N - 8; ix += 4) {
          const i = idx(ix, iz);
          if (W.waterMask[i]) continue;
          // no charters in the world's dark rim — border towns must stand in daylight
          if (Math.max(Math.abs(gridToWorld(ix)), Math.abs(gridToWorld(iz))) > 2620) continue;
          const h = W.H[i];
          if (h < 2 || h > 420) continue;
          const sl = gridSlope(ix, iz);
          if (sl > 0.22) continue;
          const dW = W.distWater[i] * CELL;
          if (dW > 700 || dW < 45) continue;
          // farmland fraction nearby
          let farm = 0, tot = 0;
          for (let dz = -6; dz <= 6; dz += 3) for (let dx = -6; dx <= 6; dx += 3) {
            const ni = idx(clamp(ix + dx, 0, N - 1), clamp(iz + dz, 0, N - 1));
            tot++; if (W.B[ni] === 1) farm++;
          }
          const x = gridToWorld(ix), z = gridToWorld(iz);
          // harbor: near sea AND near a river mouth
          let harbor = 0;
          if (W.hasCoast && dW < 200) {
            let seaNear = false;
            for (let dz = -8; dz <= 8; dz += 4) for (let dx = -8; dx <= 8; dx += 4) {
              if (W.waterMask[idx(clamp(ix + dx, 0, N - 1), clamp(iz + dz, 0, N - 1))] === 3) seaNear = true;
            }
            if (seaNear) harbor = 1;
          }
          const water = clamp01(1 - dW / 500);
          const flat = clamp01(1 - sl / 0.22);
          const central = 1 - (Math.hypot(x, z) / 4243) * 0.5;
          const score = water * 2.1 + flat * 1.8 + (farm / tot) * 2.3 + harbor * 2.2 + central * 0.8 + rr(R, 0, 0.25);
          cands.push({ x, z, score, harbor });
        }
        cands.sort((a, b) => b.score - a.score);
        const sets = [];
        function takeBest(minDist, kind, count) {
          let added = 0;
          for (const c of cands) {
            if (added >= count) break;
            let ok = true;
            for (const s of sets) if (dist2d(c.x, c.z, s.x, s.z) < minDist) { ok = false; break; }
            if (!ok) continue;
            sets.push(makeSettlement(c, kind));
            added++;
          }
          return added;
        }
        function makeSettlement(c, kind) {
          const R2 = W.rng.gen;
          const pop = kind === 'capital' ? ri(R2, 2100, 2900) : kind === 'town' ? ri(R2, 420, 1150) : ri(R2, 60, 290);
          const rad = kind === 'capital' ? 265 : kind === 'town' ? 120 + pop * 0.055 : 42 + pop * 0.09;
          return {
            name: NAME.place(W.rng.gen, kind === 'capital'),
            kind, x: c.x, z: c.z, pop, R: rad, harbor: !!c.harbor,
            fieldAng: rr(R2, 0, Math.PI),
            entries: [], streets: [], buildings: [], y: 0,
            historyTags: { besieged: 0, plague: 0, trade: 0, fire: 0 }
          };
        }
        takeBest(0, 'capital', 1);
        takeBest(1050, 'town', ri(R, 2, 3));
        takeBest(520, 'village', ri(R, 3, 5));
        if (!sets.length) throw new Error('no viable settlement sites for this seed');
        W.settlements = sets;
        W.settlements.forEach((s, i) => {
          s.id = i;
          s.origName = s.name;
          s.nameHistory = [{ name: s.name, fromDay: 0 }];
          s.nameLockedUntil = 0;
          s.mutations = 0;
        });
        W.realmName = sets[0].name;
        // flatten market square + keep pad ahead of road building
        sets.forEach(s => {
          s.y = hAt(s.x, s.z);
          flattenPad(s.x, s.z, s.kind === 'capital' ? 34 : s.kind === 'town' ? 22 : 11, s.y);
          if (s.kind === 'capital') {
            // keep site: highest ground within 0.5R
            let bx = s.x, bz = s.z, bh = -1;
            for (let a = 0; a < 40; a++) {
              const ang = a / 40 * Math.PI * 2, rad = s.R * 0.42;
              const px = s.x + Math.cos(ang) * rad, pz = s.z + Math.sin(ang) * rad;
              const hh = hAt(px, pz);
              if (hh > bh && !W.waterMask[idx(Math.round(worldToGrid(px)), Math.round(worldToGrid(pz)))]) { bh = hh; bx = px; bz = pz; }
            }
            s.keep = { x: bx, z: bz, y: bh };
            flattenPad(bx, bz, 26, bh);
          }
        });
      }
      function flattenPad(x, z, rad, ty) {
        const gx = Math.round(worldToGrid(x)), gz = Math.round(worldToGrid(z));
        const r = Math.ceil(rad / CELL) + 1;
        for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
          const nx = gx + dx, nz = gz + dz;
          if (nx < 0 || nx >= N || nz < 0 || nz >= N) continue;
          const d = Math.hypot(dx, dz) * CELL;
          if (d > rad * 1.5) continue;
          const f = smooth(1 - d / (rad * 1.5));
          const i = idx(nx, nz);
          if (!W.waterMask[i]) {
            const wd = W.distWater ? W.distWater[i] * CELL : 999;
            const wf = clamp01((wd - 18) / 45);   // never pile earth up against the water line
            W.H[i] = lerp(W.H[i], ty, f * 0.9 * wf);
          }
        }
      }

      // ----- roads -----
      function genRoads() {
        const G = 192;
        const cost = new Float32Array(G * G);
        for (let iz = 0; iz < G; iz++) for (let ix = 0; ix < G; ix++) {
          const x = (ix / (G - 1) - 0.5) * W_SIZE, z = (iz / (G - 1) - 0.5) * W_SIZE;
          const gi = idx(Math.round(worldToGrid(x)), Math.round(worldToGrid(z)));
          const sl = slopeAt(x, z);
          let c = 1 + sl * sl * 46;
          if (W.waterMask[gi]) c += 34;
          else if (W.B[gi] === 2 || W.B[gi] === 3) c += 2.4;
          else if (W.B[gi] === 5) c += 7;
          else if (W.B[gi] === 4) c += 5;
          cost[iz * G + ix] = c;
        }
        W.roadCost = cost; W.roadCostG = G;
        const astar = roadAstar;
        // connect: capital first, then each settlement to nearest connected
        const sets = W.settlements;
        const connected = [sets[0]];
        const rest = sets.slice(1).sort((a, b) => (b.kind === 'town') - (a.kind === 'town'));
        W.roads = [];
        for (const s of rest) {
          let best = null, bd = 1e18;
          for (const c of connected) { const d = dist2d(s.x, s.z, c.x, c.z); if (d < bd) { bd = d; best = c; } }
          let path = astar(s.x, s.z, best.x, best.z);
          path = chaikin(chaikin(path));
          path = resample(path, 24);
          W.roads.push({ pts: path, from: s, to: best, major: s.kind !== 'village' });
          connected.push(s);
        }
        // one loop road between the two closest towns not already directly linked
        const towns = sets.filter(s => s.kind === 'town');
        if (towns.length >= 2) {
          let path = astar(towns[0].x, towns[0].z, towns[1].x, towns[1].z);
          path = resample(chaikin(chaikin(path)), 24);
          W.roads.push({ pts: path, from: towns[0], to: towns[1], major: true });
        }
        // record entries into settlements & road mask for tree clearing
        W.roadMask = new Uint8Array(N * N);
        W.roads.forEach(rd => {
          rd.pts.forEach(p => {
            const gx = Math.round(worldToGrid(p.x)), gz = Math.round(worldToGrid(p.z));
            for (let dz = -1; dz <= 1; dz++)for (let dx = -1; dx <= 1; dx++) {
              const nx = gx + dx, nz = gz + dz;
              if (nx >= 0 && nx < N && nz >= 0 && nz < N) W.roadMask[idx(nx, nz)] = 1;
            }
          });
          registerRoadEntries(rd);
        });
        // bridges: spans of road over water — any water, sea inlets included
        W.bridges = [];
        W.roads.forEach(rd => bridgeRoad(rd));
      }
      function segInt(a, b, c, d) {
        const rx = b.x - a.x, rz = b.z - a.z, sx = d.x - c.x, sz = d.z - c.z;
        const den = rx * sz - rz * sx;
        if (Math.abs(den) < 1e-9) return null;
        const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den;
        const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) return null;
        return { x: a.x + rx * t, z: a.z + rz * t };
      }
      function bridgeRoad(rd) {
        // bridges belong where the DRAWN river crosses the road — the coarse water
        // mask misses grazing overlaps, so intersect the two polylines directly
        if (!W.rivers) return;
        for (const rv of W.rivers) {
          for (let i = 1; i < rd.pts.length; i++) {
            const a = rd.pts[i - 1], b = rd.pts[i];
            for (let j = 1; j < rv.pts.length; j++) {
              const hit = segInt(a, b, rv.pts[j - 1], rv.pts[j]);
              if (!hit) continue;
              if (W.bridges.some(br => dist2d((br.a.x + br.b.x) / 2, (br.a.z + br.b.z) / 2, hit.x, hit.z) < 45)) continue;
              const half = (rv.pts[j].w || 16) * 0.5 + 9;
              let tx = b.x - a.x, tz = b.z - a.z;
              const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
              const A = { x: hit.x - tx * half, z: hit.z - tz * half }, B = { x: hit.x + tx * half, z: hit.z + tz * half };
              W.bridges.push({
                a: A, b: B,
                y: Math.max(hAt(A.x, A.z), hAt(B.x, B.z), (rv.pts[j].y || 0) + 2.0) + 0.6
              });
              for (const p of rd.pts) if (dist2d(p.x, p.z, hit.x, hit.z) < half + 5) p.bridge = true;
              break;
            }
          }
        }
      }
      function chaikin(pts) {
        if (pts.length < 3) return pts;
        const out = [pts[0]];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          out.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 });
          out.push({ x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
        }
        out.push(pts[pts.length - 1]);
        return out;
      }
      function resample(pts, step) {
        if (pts.length < 2) return pts;
        const out = [Object.assign({}, pts[0])];
        let acc = 0;
        for (let i = 1; i < pts.length; i++) {
          let a = pts[i - 1], b = pts[i];
          let seg = dist2d(a.x, a.z, b.x, b.z);
          if (seg < 1e-6) continue;
          while (acc + seg >= step) {
            const t = (step - acc) / seg;
            const nx = a.x + (b.x - a.x) * t, nz = a.z + (b.z - a.z) * t;
            const np = { x: nx, z: nz };
            for (const k in a) if (k !== 'x' && k !== 'z' && typeof a[k] === 'number' && typeof b[k] === 'number') np[k] = a[k] + (b[k] - a[k]) * t;
            out.push(np);
            a = np; seg = dist2d(a.x, a.z, b.x, b.z); acc = 0;
          }
          acc += seg;
        }
        out.push(Object.assign({}, pts[pts.length - 1]));
        return out;
      }

      function roadAstar(x0, z0, x1, z1) {
        const G = W.roadCostG, cost = W.roadCost;
        const s = [Math.round((x0 / W_SIZE + 0.5) * (G - 1)), Math.round((z0 / W_SIZE + 0.5) * (G - 1))];
        const e = [Math.round((x1 / W_SIZE + 0.5) * (G - 1)), Math.round((z1 / W_SIZE + 0.5) * (G - 1))];
        const open = [[0, s[0], s[1]]];
        const gS = new Float32Array(G * G).fill(1e18);
        const from = new Int32Array(G * G).fill(-1);
        gS[s[1] * G + s[0]] = 0;
        const closed = new Uint8Array(G * G);
        let iter = 0;
        while (open.length && iter++ < 90000) {
          let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
          const cur3 = open.splice(bi, 1)[0];
          const ix = cur3[1], iz = cur3[2];
          const ci = iz * G + ix;
          if (closed[ci]) continue;
          closed[ci] = 1;
          if (ix === e[0] && iz === e[1]) {
            const path = [];
            let cur = ci;
            while (cur >= 0) { path.push(cur); cur = from[cur]; }
            path.reverse();
            return path.map(i => ({ x: ((i % G) / (G - 1) - 0.5) * W_SIZE, z: (((i / G) | 0) / (G - 1) - 0.5) * W_SIZE }));
          }
          for (let d = 0; d < 8; d++) {
            const nx = ix + [1, -1, 0, 0, 1, 1, -1, -1][d], nz = iz + [0, 0, 1, -1, 1, -1, 1, -1][d];
            if (nx < 0 || nx >= G || nz < 0 || nz >= G) continue;
            const ni = nz * G + nx;
            if (closed[ni]) continue;
            const step = d < 4 ? 1 : 1.4142;
            const ng = gS[ci] + (cost[ci] + cost[ni]) * 0.5 * step;
            if (ng < gS[ni]) {
              gS[ni] = ng; from[ni] = ci;
              const hx = Math.abs(nx - e[0]), hz = Math.abs(nz - e[1]);
              open.push([ng + Math.max(hx, hz) + 0.4142 * Math.min(hx, hz), nx, nz]);
            }
          }
        }
        return [{ x: x0, z: z0 }, { x: x1, z: z1 }]; // fallback straight
      }
      function registerRoadEntries(rd) {
        [rd.from, rd.to].forEach(s => {
          let entry = null;
          if (s === rd.from) {
            for (const p of rd.pts) { if (dist2d(p.x, p.z, s.x, s.z) > s.R * 0.92) { entry = p; break; } }
          } else {
            for (let i = rd.pts.length - 1; i >= 0; i--) {
              if (dist2d(rd.pts[i].x, rd.pts[i].z, s.x, s.z) > s.R * 0.92) { entry = rd.pts[i]; break; }
            }
          }
          if (entry) s.entries.push({ x: entry.x, z: entry.z });
        });
      }

      // ----- streets, lots, buildings -----
      const ARCH = { HOUSE: 0, LONGHOUSE: 1, SHOP: 2, SMITHY: 3, MILL: 4, GRANARY: 5, TAVERN: 6, TEMPLE: 7, WAREHOUSE: 8, TOWER: 9, WALL: 10, KEEP: 11, UNIVERSITY: 12, ARENA: 13 };

      function genTownPlans() {
        const R = W.rng.gen;
        W.settlements.forEach(s => planStreetsFor(s, R));
      }
      function planStreetsFor(s, R) {
        const segs = [];   // {ax,az,bx,bz,w,kind}
        const cx = s.x, cz = s.z;
        // ensure at least one entry (dead-end hamlets)
        if (!s.entries.length) s.entries.push({ x: cx + s.R, z: cz });
        // spokes: entry -> center, gently bent
        s.entries.forEach(e => {
          const mx = (e.x + cx) / 2 + rr(R, -s.R * 0.14, s.R * 0.14);
          const mz = (e.z + cz) / 2 + rr(R, -s.R * 0.14, s.R * 0.14);
          const path = resample(chaikin([{ x: e.x, z: e.z }, { x: mx, z: mz }, { x: cx, z: cz }]), 16);
          for (let i = 0; i < path.length - 1; i++) segs.push({ ax: path[i].x, az: path[i].z, bx: path[i + 1].x, bz: path[i + 1].z, w: s.kind === 'village' ? 4 : 5.5, kind: 'spoke' });
          s.streets.push({ pts: path, w: s.kind === 'village' ? 4.2 : 5.2 });
        });
        if (s.kind !== 'village') {
          // ring street
          const rr0 = s.R * 0.52;
          const ring = [];
          const nR = s.kind === 'capital' ? 18 : 12;
          const ph = rr(R, 0, 6.28);
          for (let i = 0; i <= nR; i++) {
            const a = i / nR * Math.PI * 2;
            const rad = rr0 * (1 + 0.13 * Math.sin(a * 3 + ph));
            ring.push({ x: cx + Math.cos(a) * rad, z: cz + Math.sin(a) * rad });
          }
          const ringR = resample(chaikin(ring), 15);
          for (let i = 0; i < ringR.length - 1; i++) segs.push({ ax: ringR[i].x, az: ringR[i].z, bx: ringR[i + 1].x, bz: ringR[i + 1].z, w: 4.5, kind: 'ring' });
          s.streets.push({ pts: ringR, w: 4.2 });
          if (s.kind === 'capital') {
            // outer ring inside the walls
            const rr1 = s.R * 0.82;
            const ring2 = [];
            const ph2 = rr(R, 0, 6.28);
            for (let i = 0; i <= 22; i++) {
              const a = i / 22 * Math.PI * 2;
              const rad = rr1 * (1 + 0.09 * Math.sin(a * 4 + ph2));
              ring2.push({ x: cx + Math.cos(a) * rad, z: cz + Math.sin(a) * rad });
            }
            const ring2R = resample(chaikin(ring2), 15);
            for (let i = 0; i < ring2R.length - 1; i++) segs.push({ ax: ring2R[i].x, az: ring2R[i].z, bx: ring2R[i + 1].x, bz: ring2R[i + 1].z, w: 4, kind: 'ring' });
            s.streets.push({ pts: ring2R, w: 3.8 });
          }
          // radial lanes
          const nL = s.kind === 'capital' ? 10 : 4;
          for (let l = 0; l < nL; l++) {
            const a = rr(R, 0, Math.PI * 2);
            const r0 = s.R * 0.2, r1 = s.R * rr(R, 0.7, 0.98);
            const path = resample(chaikin([
              { x: cx + Math.cos(a) * r0, z: cz + Math.sin(a) * r0 },
              { x: cx + Math.cos(a + rr(R, -0.25, 0.25)) * (r0 + r1) / 2, z: cz + Math.sin(a + rr(R, -0.25, 0.25)) * (r0 + r1) / 2 },
              { x: cx + Math.cos(a) * r1, z: cz + Math.sin(a) * r1 }
            ]), 15);
            for (let i = 0; i < path.length - 1; i++) segs.push({ ax: path[i].x, az: path[i].z, bx: path[i + 1].x, bz: path[i + 1].z, w: 3.6, kind: 'lane' });
            s.streets.push({ pts: path, w: 3.4 });
          }
        } else {
          // short lanes make the village a proper crossroads
          const nL = ri(R, 1, 2);
          for (let l = 0; l < nL; l++) {
            const a = rr(R, 0, Math.PI * 2);
            const path = resample(chaikin([
              { x: cx + Math.cos(a) * 5, z: cz + Math.sin(a) * 5 },
              { x: cx + Math.cos(a + rr(R, -0.3, 0.3)) * s.R * 0.5, z: cz + Math.sin(a + rr(R, -0.3, 0.3)) * s.R * 0.5 },
              { x: cx + Math.cos(a) * s.R * 0.9, z: cz + Math.sin(a) * s.R * 0.9 }
            ]), 14);
            for (let i = 0; i < path.length - 1; i++) segs.push({ ax: path[i].x, az: path[i].z, bx: path[i + 1].x, bz: path[i + 1].z, w: 3.2, kind: 'lane' });
            s.streets.push({ pts: path, w: 3.2 });
          }
        }
        s.segs = segs;
      }

      function genBuildings() {
        const R = W.rng.gen;
        const hash = new Map();   // spatial hash of placed lots (world, 8m cells)
        function hkey(x, z) { return ((x / 8) | 0) + ':' + ((z / 8) | 0); }
        function canPlace(x, z, r) {
          for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            const arr = hash.get(hkey(x + dx * 8, z + dz * 8));
            if (!arr) continue;
            for (const o of arr) if (dist2d(x, z, o.x, o.z) < r + o.r) return false;
          }
          return true;
        }
        function place(x, z, r) {
          const k = hkey(x, z);
          if (!hash.has(k)) hash.set(k, []);
          hash.get(k).push({ x, z, r });
        }
        function waterNear(x, z, d) {
          const gi = idx(Math.round(worldToGrid(x)), Math.round(worldToGrid(z)));
          return W.distWater[gi] * CELL < d;
        }
        let totalB = 0;
        W.settlements.forEach(s => {
          const tierBase = s.kind === 'capital' ? 2 : s.kind === 'town' ? 1.5 : 1;
          const target = s.kind === 'capital' ? 950 : s.kind === 'town' ? Math.min(360, Math.round(s.pop * 0.30)) : Math.min(42, Math.round(s.pop * 0.24) + 8);
          const B = s.buildings;
          place(s.x, s.z, s.kind === 'capital' ? 26 : s.kind === 'town' ? 15 : 7); // reserve the square
          if (s.keep) place(s.keep.x, s.keep.z, 26);
          // temple lot beside the square (towns and capital)
          if (s.kind !== 'village') {
            const a = rr(R, 0, Math.PI * 2);
            const tx = s.x + Math.cos(a) * (s.kind === 'capital' ? 52 : 34), tz = s.z + Math.sin(a) * (s.kind === 'capital' ? 52 : 34);
            if (canPlace(tx, tz, 11) && !waterNear(tx, tz, 10)) {
              B.push({ t: ARCH.TEMPLE, x: tx, z: tz, ry: Math.atan2(s.x - tx, s.z - tz), tier: s.kind === 'capital' ? 3 : 2, sc: s.kind === 'capital' ? 1.15 : 1 });
              place(tx, tz, 11);
              flattenPad(tx, tz, 13, hAt(tx, tz));
            }
          }
          // walk street segments placing lots along both sides
          let n = 0;
          const segs = s.segs;
          for (let pass = 0; pass < 2 && n < target; pass++) {
            for (const seg of segs) {
              if (n >= target) break;
              const dxs = seg.bx - seg.ax, dzs = seg.bz - seg.az;
              const len = Math.hypot(dxs, dzs);
              if (len < 4) continue;
              const nx = -dzs / len, nz = dxs / len;
              const steps = Math.max(1, Math.floor(len / 8.5));
              for (let k = 0; k < steps && n < target; k++) {
                const t = (k + 0.5) / steps;
                const px = seg.ax + dxs * t, pz = seg.az + dzs * t;
                for (const side of [1, -1]) {
                  if (n >= target) break;
                  if (chance(R, pass === 0 ? 0.2 : 0.55)) continue;   // organic gaps
                  const depth = rr(R, 7.5, 10.5);
                  const off = seg.w / 2 + depth / 2 + rr(R, 0.4, 1.6);
                  const bx = px + nx * off * side, bz = pz + nz * off * side;
                  const dC = dist2d(bx, bz, s.x, s.z);
                  if (dC > s.R) continue;
                  if (waterNear(bx, bz, 9)) continue;
                  const h0 = hAt(bx, bz);
                  if (h0 < SEA_Y + 0.9) continue;   // no houses below the tide line
                  let ok = true;
                  for (let c = 0; c < 4; c++) {
                    const hx2 = bx + [4, -4, 4, -4][c], hz2 = bz + [4, 4, -4, -4][c];
                    if (Math.abs(hAt(hx2, hz2) - h0) > 4.2) { ok = false; break; }
                  }
                  if (!ok) continue;
                  const lotR = rr(R, 5.2, 6.6);
                  if (!canPlace(bx, bz, lotR * 0.62)) continue;
                  place(bx, bz, lotR * 0.62);
                  const ry = Math.atan2(nx * side, nz * side) + Math.PI;
                  const dd = dC / s.R;
                  let t2, tier;
                  if (dd < 0.32) {
                    t2 = pick(R, s.kind === 'village' ? [ARCH.HOUSE, ARCH.HOUSE, ARCH.LONGHOUSE] :
                      [ARCH.SHOP, ARCH.SHOP, ARCH.HOUSE, ARCH.TAVERN, ARCH.SMITHY, s.harbor ? ARCH.WAREHOUSE : ARCH.SHOP]);
                    tier = clamp(Math.round(tierBase + rr(R, -0.2, 1.2)), 1, 3);
                  } else if (dd < 0.66) {
                    t2 = pick(R, [ARCH.HOUSE, ARCH.HOUSE, ARCH.HOUSE, ARCH.LONGHOUSE, ARCH.SHOP]);
                    tier = clamp(Math.round(tierBase + rr(R, -0.6, 0.8)), 1, 3);
                  } else {
                    t2 = pick(R, [ARCH.HOUSE, ARCH.HOUSE, ARCH.LONGHOUSE, ARCH.GRANARY]);
                    tier = clamp(Math.round(tierBase + rr(R, -1.1, 0.3)), 1, 3);
                  }
                  B.push({ t: t2, x: bx, z: bz, ry, tier, sc: rr(R, 0.92, 1.1) });
                  n++;
                }
              }
            }
          }
          // keep & walls (capital)
          if (s.kind === 'capital') {
            B.push({ t: ARCH.KEEP, x: s.keep.x, z: s.keep.z, ry: rr(R, 0, 6.28), tier: 3, sc: 1 });
            const wallR = s.R * 0.72;
            const nV = 26;
            const pts = [];
            for (let i = 0; i < nV; i++) {
              const a = i / nV * Math.PI * 2;
              const rad = wallR * (1 + 0.08 * Math.sin(a * 3 + 1.7));
              pts.push({ x: s.x + Math.cos(a) * rad, z: s.z + Math.sin(a) * rad });
            }
            s.wall = pts;
            // gates where spokes cross the wall
            s.gates = [];
            s.entries.forEach(e => {
              const a = Math.atan2(e.z - s.z, e.x - s.x);
              s.gates.push(a);
            });
          }
          // wells & market stalls
          s.props = [{ t: 'well', x: s.x, z: s.z }];
          const nS = s.kind === 'capital' ? 11 : s.kind === 'town' ? 6 : 1;
          for (let i = 0; i < nS; i++) {
            const a = rr(R, 0, 6.28), rad = rr(R, 7, s.kind === 'capital' ? 26 : s.kind === 'town' ? 15 : 9);
            s.props.push({ t: 'stall', x: s.x + Math.cos(a) * rad, z: s.z + Math.sin(a) * rad, ry: rr(R, 0, 6.28), col: pick(R, PAL.canopyA) });
          }
          if (s.kind !== 'village') {
            const nP = s.kind === 'capital' ? 3 : 2;
            for (let i = 0; i < nP; i++) {
              const a = rr(R, 0, 6.28), rad = rr(R, 10, s.kind === 'capital' ? 30 : 18);
              s.props.push({ t: 'pennant', x: s.x + Math.cos(a) * rad, z: s.z + Math.sin(a) * rad, col: pick(R, PAL.canopyA) });
            }
          }
          // yard clutter: hay, barrels, fences, the odd tree
          const nScatter = Math.round(5 + s.pop / 50);
          for (let i = 0; i < nScatter; i++) {
            const a = rr(R, 0, 6.28), rad = rr(R, s.R * 0.1, s.R * 0.88);
            const px2 = s.x + Math.cos(a) * rad, pz2 = s.z + Math.sin(a) * rad;
            if (waterNear(px2, pz2, 6)) continue;
            if (!canPlace(px2, pz2, 1.8)) continue;
            place(px2, pz2, 1.3);
            s.props.push({ t: pick(R, ['hay', 'hay', 'barrel', 'fence', 'fence', 'tree']), x: px2, z: pz2, ry: rr(R, 0, 6.28) });
          }
          totalB += B.length;
        });
        // mills on rivers near settlements
        W.mills = [];
        W.settlements.forEach(s => {
          let best = null, bd = 560;
          W.rivers.forEach(rv => rv.pts.forEach(p => {
            const d = dist2d(p.x, p.z, s.x, s.z);
            if (d < bd && d > s.R * 0.5) { bd = d; best = p; }
          }));
          if (best) {
            // put the mill on the bank: step away from river center
            const away = Math.atan2(s.z - best.z, s.x - best.x);
            const mx = best.x + Math.cos(away) * (best.w * 0.5 + 5);
            const mz = best.z + Math.sin(away) * (best.w * 0.5 + 5);
            if (slopeAt(mx, mz) < 0.5) {
              W.mills.push({ x: mx, z: mz, ry: away + Math.PI / 2, wx: best.x + Math.cos(away) * (best.w * 0.5 - 0.5), wz: best.z + Math.sin(away) * (best.w * 0.5 - 0.5), wy: best.y });
              s.buildings.push({ t: ARCH.MILL, x: mx, z: mz, ry: away + Math.PI / 2, tier: 2, sc: 1 });
            }
          }
        });
        // lone watchtowers on high ground near roads
        W.towers = [];
        const R2 = W.rng.gen;
        let tries = 0;
        while (W.towers.length < 2 && tries++ < 300) {
          const rd = pick(R2, W.roads);
          if (!rd || !rd.pts.length) break;
          const p = pick(R2, rd.pts);
          const a = rr(R2, 0, 6.28);
          const tx = p.x + Math.cos(a) * rr(R2, 60, 150), tz = p.z + Math.sin(a) * rr(R2, 60, 150);
          const h = hAt(tx, tz);
          if (h < 40 || slopeAt(tx, tz) > 0.45) continue;
          let farEnough = true;
          W.settlements.forEach(s => { if (dist2d(tx, tz, s.x, s.z) < s.R + 320) farEnough = false; });
          W.towers.forEach(t => { if (dist2d(tx, tz, t.x, t.z) < 900) farEnough = false; });
          if (!farEnough) continue;
          W.towers.push({ x: tx, z: tz });
        }
      }

      // ----- trees & rocks -----
      function genFlora() {
        const R = W.rng.gen;
        const dec = [], pine = [], rocks = [];
        const step = 13.5;
        const nn = Math.floor(W_SIZE / step);
        for (let iz = 0; iz < nn; iz++) {
          for (let ix = 0; ix < nn; ix++) {
            const x = (ix / nn - 0.5) * W_SIZE + rr(R, -6, 6);
            const z = (iz / nn - 0.5) * W_SIZE + rr(R, -6, 6);
            if (Math.abs(x) > W_SIZE / 2 - 80 || Math.abs(z) > W_SIZE / 2 - 80) continue;
            const gi = idx(Math.round(worldToGrid(x)), Math.round(worldToGrid(z)));
            const b = W.B[gi];
            if (W.waterMask[gi] || W.roadMask[gi]) continue;
            let dens = 0, type = 0;
            if (b === 2) { dens = 0.85; type = 0; }
            else if (b === 3) { dens = 0.62; type = 1; }
            else if (b === 0) { dens = 0.045; type = 0; }
            else if (b === 5) { dens = 0.11; type = 0; }
            else if (b === 4) { dens = 0.05; type = 1; }
            if (dens <= 0) continue;
            if (R() > dens) continue;
            const sl = gridSlope(gi % N, (gi / N) | 0);
            if (sl > 0.75) continue;
            // clear around settlements
            let clear = false;
            for (const s of W.settlements) { if (dist2d(x, z, s.x, s.z) < s.R * 1.12) { clear = true; break; } }
            if (clear) continue;
            const h = hAt(x, z);
            if (h > 780) continue;
            const e = { x, y: h - 0.25, z, s: rr(R, 0.9, 1.55), ry: rr(R, 0, 6.28) };
            if (type === 0 && h > 330) type = 1; // altitude pushes to pine
            (type === 0 ? dec : pine).push(e);
            if (dec.length + pine.length > 30000) break;
          }
        }
        // rocks on peaks and cliffs
        for (let t = 0; t < 4000; t++) {
          const x = rr(R, -2950, 2950), z = rr(R, -2950, 2950);
          const gi = idx(Math.round(worldToGrid(x)), Math.round(worldToGrid(z)));
          if (W.B[gi] !== 4 && !(gridSlope(gi % N, (gi / N) | 0) > 0.55 && chance(R, 0.3))) continue;
          if (W.waterMask[gi]) continue;
          rocks.push({ x, y: hAt(x, z) - 0.4, z, s: rr(R, 0.7, 2.6), ry: rr(R, 0, 6.28) });
          if (rocks.length >= 1500) break;
        }
        // dormant seedlings at the wood's edge — over decades the forest can creep outward
        let dorm = 0;
        for (let t = 0; t < 7000 && dorm < 2400; t++) {
          const x = rr(R, -2850, 2850), z = rr(R, -2850, 2850);
          const gi = idx(Math.round(worldToGrid(x)), Math.round(worldToGrid(z)));
          if (W.B[gi] !== 0 || W.waterMask[gi] || W.roadMask[gi]) continue;
          const g2 = idx(Math.round(worldToGrid(clamp(x + rr(R, -45, 45), -2990, 2990))), Math.round(worldToGrid(clamp(z + rr(R, -45, 45), -2990, 2990))));
          if (W.B[g2] !== 2 && W.B[g2] !== 3) continue;
          let clear = false;
          for (const s of W.settlements) { if (dist2d(x, z, s.x, s.z) < s.R * 1.3) { clear = true; break; } }
          if (clear) continue;
          (W.B[g2] === 3 ? pine : dec).push({ x, y: hAt(x, z) - 0.25, z, s: rr(R, 0.9, 1.3), ry: rr(R, 0, 6.28), dormant: true });
          dorm++;
        }
        W.flora = { dec, pine, rocks };
      }

      // ----- houses, dynasty & the founding cast -----
      const NAMES_M = ['Aldric', 'Berenger', 'Cedric', 'Doran', 'Edmund', 'Godfrey', 'Hakon', 'Isen', 'Jocelin', 'Leofric', 'Maldred', 'Osric', 'Roderic', 'Sigmund', 'Theobald', 'Ulric', 'Waldemar', 'Anselm', 'Bertram', 'Corwin'];
      const NAMES_F = ['Adela', 'Brunhild', 'Cateline', 'Duessa', 'Elswith', 'Frieda', 'Gisela', 'Helewise', 'Isolde', 'Jorunn', 'Livia', 'Maelis', 'Oriana', 'Rosamund', 'Sybilla', 'Theda', 'Una', 'Berta', 'Amice', 'Ysolt'];
      const TRAITS = ['bold', 'craven', 'just', 'cruel', 'shrewd', 'dull', 'pious', 'cynical', 'fertile', 'sickly', 'comely', 'stern', 'gentle', 'greedy', 'temperate', 'quarrelsome'];
      const CHARGES = ['stag', 'tower', 'wave', 'oak', 'wolf', 'comet', 'key', 'sun', 'moon', 'star', 'cross', 'chevron', 'ring', 'fish', 'axe', 'rose'];
      const SIGIL_PAIRS = [['#8c2f2f', '#e8dcc0'], ['#2f4d8c', '#e8dcc0'], ['#2f6b3a', '#e8dcc0'], ['#7a5c9e', '#e8dcc0'], ['#1f2a38', '#c9a227'], ['#9e6b1f', '#1f2a38'], ['#e8dcc0', '#8c2f2f'], ['#4a7a8c', '#f0e6cf']];
      function drawCharge(g, ch, col, s) {
        g.strokeStyle = col; g.fillStyle = col; g.lineWidth = s * 0.07; g.lineCap = 'round';
        const c = s / 2, u = s / 10;
        g.beginPath();
        switch (ch) {
          case 'stag': g.moveTo(c - 2.6 * u, c + 3 * u); g.lineTo(c - 2.6 * u, c - u); g.lineTo(c - 4 * u, c - 3.4 * u); g.moveTo(c - 2.6 * u, c - u); g.lineTo(c - u, c - 3.6 * u);
            g.moveTo(c + 2.6 * u, c + 3 * u); g.lineTo(c + 2.6 * u, c - u); g.lineTo(c + 4 * u, c - 3.4 * u); g.moveTo(c + 2.6 * u, c - u); g.lineTo(c + u, c - 3.6 * u); g.stroke(); break;
          case 'tower': g.fillRect(c - 2 * u, c - 1.4 * u, 4 * u, 4.4 * u); g.fillRect(c - 2.6 * u, c - 2.6 * u, 1.4 * u, 1.6 * u); g.fillRect(c - 0.7 * u, c - 2.6 * u, 1.4 * u, 1.6 * u); g.fillRect(c + 1.2 * u, c - 2.6 * u, 1.4 * u, 1.6 * u); break;
          case 'wave': g.lineWidth = s * 0.09; for (const dy of [-1.4 * u, u]) { g.moveTo(c - 3.4 * u, c + dy); g.quadraticCurveTo(c - 1.7 * u, c + dy - 2 * u, c, c + dy); g.quadraticCurveTo(c + 1.7 * u, c + dy + 2 * u, c + 3.4 * u, c + dy); } g.stroke(); break;
          case 'oak': g.arc(c, c - u, 2.2 * u, 0, 7); g.fill(); g.fillRect(c - 0.6 * u, c + 0.6 * u, 1.2 * u, 2.8 * u); break;
          case 'wolf': g.moveTo(c - 3 * u, c + 3 * u); g.lineTo(c - u, c - 2 * u); g.lineTo(c - 2 * u, c - 3.4 * u); g.lineTo(c, c - 1.8 * u); g.lineTo(c + 2 * u, c - 3.4 * u); g.lineTo(c + u, c - 2 * u); g.lineTo(c + 3 * u, c + 3 * u); g.closePath(); g.fill(); break;
          case 'comet': g.arc(c + 1.6 * u, c - 1.6 * u, 1.5 * u, 0, 7); g.fill(); g.lineWidth = s * 0.1; g.moveTo(c + 0.4 * u, c - 0.4 * u); g.lineTo(c - 3.2 * u, c + 3.2 * u); g.stroke(); break;
          case 'key': g.lineWidth = s * 0.09; g.arc(c, c - 2 * u, 1.4 * u, 0, 7); g.moveTo(c, c - 0.6 * u); g.lineTo(c, c + 3.2 * u); g.moveTo(c, c + 3.2 * u); g.lineTo(c + 1.6 * u, c + 3.2 * u); g.moveTo(c, c + 2 * u); g.lineTo(c + 1.2 * u, c + 2 * u); g.stroke(); break;
          case 'sun': g.arc(c, c, 1.8 * u, 0, 7); g.fill(); g.lineWidth = s * 0.06; for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283; g.moveTo(c + Math.cos(a) * 2.4 * u, c + Math.sin(a) * 2.4 * u); g.lineTo(c + Math.cos(a) * 3.6 * u, c + Math.sin(a) * 3.6 * u); } g.stroke(); break;
          case 'moon': g.arc(c, c, 2.6 * u, 0.6, 5.7); g.stroke(); g.lineWidth = s * 0.12; break;
          case 'star': for (let k = 0; k < 5; k++) {
            const a = -1.5708 + k * 2.513; const b = a + 1.2566;
            g.lineTo(c + Math.cos(a) * 3 * u, c + Math.sin(a) * 3 * u); g.lineTo(c + Math.cos(b + 0) * 1.2 * u * Math.cos(1.2566), c + Math.sin(b) * 1.3 * u);
          } g.closePath(); g.fill(); break;
          case 'cross': g.fillRect(c - 0.8 * u, c - 3.2 * u, 1.6 * u, 6.4 * u); g.fillRect(c - 3.2 * u, c - 0.8 * u, 6.4 * u, 1.6 * u); break;
          case 'chevron': g.lineWidth = s * 0.14; g.moveTo(c - 3.2 * u, c + 2.4 * u); g.lineTo(c, c - 1.6 * u); g.lineTo(c + 3.2 * u, c + 2.4 * u); g.stroke(); break;
          case 'ring': g.lineWidth = s * 0.12; g.arc(c, c, 2.4 * u, 0, 7); g.stroke(); break;
          case 'fish': g.moveTo(c - 3.2 * u, c); g.quadraticCurveTo(c, c - 2.4 * u, c + 2.4 * u, c); g.quadraticCurveTo(c, c + 2.4 * u, c - 3.2 * u, c); g.fill(); g.fillRect(c + 2.2 * u, c - 1.2 * u, 1.4 * u, 2.4 * u); break;
          case 'axe': g.fillRect(c - 0.5 * u, c - 3 * u, u, 6.4 * u); g.moveTo(c + 0.5 * u, c - 3 * u); g.quadraticCurveTo(c + 3.4 * u, c - 2.4 * u, c + 3 * u, c + 0.4 * u); g.lineTo(c + 0.5 * u, c - 0.6 * u); g.fill(); break;
          default: g.arc(c, c, 2.4 * u, 0, 7); g.fill(); g.fillStyle = 'rgba(0,0,0,0.25)'; g.arc(c, c, 1.2 * u, 0, 7); g.fill();
        }
      }
      function makeSigil(R) {
        const s = 48, cv = document.createElement('canvas');
        cv.width = cv.height = s;
        const g = cv.getContext('2d');
        const pair = pick(R, SIGIL_PAIRS);
        const split = ri(R, 0, 2);
        g.fillStyle = pair[0]; g.fillRect(0, 0, s, s);
        if (split === 1) { g.fillStyle = pair[1]; g.fillRect(s / 2, 0, s / 2, s); }
        else if (split === 2) { g.fillStyle = pair[1]; g.fillRect(0, s / 2, s, s / 2); }
        const charge = pick(R, CHARGES);
        drawCharge(g, charge, split === 0 ? pair[1] : (chance(R, 0.5) ? pair[0] : pair[1]), s);
        g.strokeStyle = 'rgba(43,35,32,0.8)'; g.lineWidth = 3; g.strokeRect(0, 0, s, s);
        return { colA: pair[0], colB: pair[1], charge, canvas: cv, url: cv.toDataURL() };
      }
      let NOTABLE_ID = 1;
      function makeNotable(o) {
        const R = o.rng || W.rng.gen;
        const sex = o.sex || (chance(R, 0.5) ? 'm' : 'f');
        const n = {
          id: NOTABLE_ID++,
          given: o.given || pick(R, sex === 'm' ? (W.activeNamesM || NAMES_M) : (W.activeNamesF || NAMES_F)),
          house: o.house !== undefined ? o.house : -2,
          sex, age: o.age !== undefined ? o.age : rr(R, 20, 50),
          traits: o.traits || [pick(R, TRAITS), pick(R, TRAITS)],
          spouse: o.spouse || null, parent: o.parent || null,
          role: o.role || '', alive: true, epithet: ''
        };
        if (n.traits[0] === n.traits[1]) n.traits[1] = pick(R, TRAITS);
        W.notables.push(n);
        if (typeof logEvent === 'function' && o.parent !== undefined) {
          logEvent('born', [n.id, o.parent], n.house >= 0 ? [n.house] : [], [], 'birth');
        }
        return n;
      }
      function houseName(hi) {
        if (hi === -1) return 'the Crown';
        if (hi === -2) return 'the court';
        return 'House ' + W.houses[hi].name;
      }
      function nName(n) {
        const h = n.house;
        const suffix = h === -1 ? '' : (h >= 0 ? ' thuộc Gia Tộc ' + W.houses[h].name : '');
        return n.given + suffix + (n.epithet ? ' ' + n.epithet : '');
      }
      function monarchTitle(n) {
        const cnt = W.nameCounts[n.given] || 1;
        const ords = ['', '', 'Đệ Nhị', 'Đệ Tam', 'Đệ Tứ', 'Đệ Ngũ', 'Đệ Lục', 'Đệ Thất', 'Đệ Bát', 'Đệ Cửu', 'Đệ Thập'];
        return (n.sex === 'm' ? 'Vua ' : 'Nữ Hoàng ') + n.given +
          (cnt > 1 ? ' ' + (ords[cnt] || 'Đệ ' + cnt) + ' của triều đại ' + (n.sex === 'm' ? 'ngài' : 'bà') : '');
      }
      function genHouses() {
        const R = W.rng.gen;
        W.notables = []; W.nameCounts = {};
        NOTABLE_ID = 1;
        const others = W.settlements.slice(1).sort((a, b) => b.pop - a.pop);
        const nH = Math.min(5, others.length);
        W.houses = [];
        const beasts = ['Wolf', 'Stag', 'Raven', 'Boar', 'Heron', 'Falcon', 'Bear', 'Ox'];
        const sufs = ['mark', 'holt', 'gard', 'mere', 'fell', 'wood'];
        const usedHN = new Set();
        for (let i = 0; i < nH; i++) {
          let hn, g2 = 0;
          do { hn = pick(R, beasts) + pick(R, sufs); } while (usedHN.has(hn) && g2++ < 30);
          usedHN.add(hn);
          const sig = makeSigil(R);
          const h = {
            name: hn, colA: sig.colA, colB: sig.colB, charge: sig.charge, canvas: sig.canvas, url: sig.url,
            seat: others[i], loyalty: rr(R, 52, 74), grudges: {}, exiled: false, head: null
          };
          others[i].owner = i;
          W.houses.push(h);
        }
        W.settlements[0].owner = -1;
        others.slice(nH).forEach(s => {
          let best = -1, bd = dist2d(s.x, s.z, W.settlements[0].x, W.settlements[0].z);
          W.houses.forEach((h, i) => { const d = dist2d(s.x, s.z, h.seat.x, h.seat.z); if (d < bd) { bd = d; best = i; } });
          s.owner = best;
        });
        W.crownSigil = makeSigil(R);
        // the dynasty
        const mAge = rr(R, 30, 46);
        const monarch = makeNotable({ house: -1, age: mAge, role: 'monarch' });
        const consort = makeNotable({ house: -1, sex: monarch.sex === 'm' ? 'f' : 'm', age: mAge + rr(R, -6, 4), role: 'consort', spouse: monarch.id });
        monarch.spouse = consort.id;
        const nKids = ri(R, 1, 3);
        for (let k = 0; k < nKids; k++) makeNotable({ house: -1, age: rr(R, 1, Math.max(2, mAge - 19)), parent: monarch.id });
        W.nameCounts[monarch.given] = 1;
        monarch.wasMonarch = true;
        W.pol = { monarch: monarch.id, legitimacy: 62, war: null, regency: null, peaceUntil: 0, crisis: false };
        // house families
        W.houses.forEach((h, hi) => {
          const hAge = rr(R, 34, 56);
          const head = makeNotable({ house: hi, age: hAge, role: 'head' });
          h.head = head.id;
          const sp = makeNotable({ house: hi, sex: head.sex === 'm' ? 'f' : 'm', age: hAge + rr(R, -6, 4), spouse: head.id });
          head.spouse = sp.id;
          const kids = ri(R, 1, 3);
          for (let k = 0; k < kids; k++) makeNotable({ house: hi, age: rr(R, 1, Math.max(2, hAge - 18)), parent: head.id });
        });
        // court flavor
        makeNotable({ house: -2, age: rr(R, 42, 64), role: 'High Priest' });
        makeNotable({ house: -2, age: rr(R, 36, 58), role: 'Master of Coin' });
        makeNotable({ house: -2, age: rr(R, 30, 55), role: 'Court Chronicler' });

        // Factions, Climate, Foreign Powers, Relics
        W.factions = [
          { id: 'church', name: 'Giáo hội', power: 50, loyalty: 80 },
          { id: 'merchants', name: 'Hội Thương gia', power: 50, loyalty: 80 },
          { id: 'old_nobles', name: 'Quý tộc Cũ', power: 50, loyalty: 80 },
          { id: 'new_nobles', name: 'Quý tộc Mới', power: 50, loyalty: 80 }
        ];
        W.climate = { phase: 'golden', phaseStart: 0, phaseDur: rr(R, 360 * 20, 360 * 50) };
        W.foreignPowers = [
          { id: 'north', name: 'Đế chế Phương Bắc', power: 100, relation: 0 },
          { id: 'east', name: 'Liên minh Phía Đông', power: 100, relation: 0 },
          { id: 'south', name: 'Các Vương quốc Đất Nam', power: 100, relation: 0 }
        ];
        W.relics = [];
        W.battlefields = [];
      }

      // ----- the full pipeline -----
      const GEN_STEPS = [
        ['Shaping the bones of the earth…', genTerrain],
        ['Carving river and shore…', genHydrology],
        ['Sowing meadow and marsh…', genBiomes],
        ['Choosing ground for hearth and hall…', genSettlements],
        ['Laying the king’s roads…', genRoads],
        ['Drawing streets and squares…', genTownPlans],
        ['Raising keep, temple, and hovel…', genBuildings],
        ['Seating the great houses…', genHouses],
        ['Planting the great woods…', genFlora]
      ];

      /* =======================================================================
         RENDERING
         ======================================================================= */
      let renderer, camera, scene = null, sunLight, hemiLight, skyMesh, skyU;
      const MAT = {};
      const WATERU = {
        uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.2) }, uSunCol: { value: new THREE.Color(0xfff4d8) },
        uFogCol: { value: new THREE.Color(0xd2d3bb) }, uFogNear: { value: 900 }, uFogFar: { value: 6800 }, uNight: { value: 0 }
      };
      let renderTod = 0.34;      // visual time-of-day, decoupled from sim speed
      let fpsAvg = 60, degradeStep = 0, degradeTimer = 0;
      const ARCH_CACHE = new Map();

      function initRenderer() {
        renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, innerWidth <= 760 ? 1.6 : 2));
        renderer.setSize(innerWidth, innerHeight);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        document.getElementById('app').appendChild(renderer.domElement);
        camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 2, 16000);
        window.addEventListener('resize', () => {
          renderer.setSize(innerWidth, innerHeight);
          camera.aspect = innerWidth / innerHeight;
          camera.updateProjectionMatrix();
        });
        MAT.world = patchWorldMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }));
        MAT.road = patchWorldMaterial(new THREE.MeshLambertMaterial({
          vertexColors: true, side: THREE.DoubleSide,
          polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
        }));
        buildSky();
      }

      // ---------- sky ----------
      const SKY_VS = 'varying vec3 vDir;\nvoid main(){ vDir = position; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; gl_Position.z = gl_Position.w; }';
      const SKY_FS = [
        'varying vec3 vDir;',
        'uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uMoonDir; uniform vec3 uMoonTint;',
        'uniform float uNight; uniform float uTime;',
        'float hash3(vec3 p){ p = fract(p*0.3183 + vec3(0.11,0.17,0.23)); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }',
        'void main(){',
        '  vec3 d = normalize(vDir);',
        '  float e = d.y;',
        '  vec3 col = mix(uHor, uZen, pow(clamp(e,0.0,1.0), 0.58));',
        '  if(e < 0.0) col = mix(uHor, vec3(0.035,0.033,0.045), clamp(-e*2.6, 0.0, 1.0));',
        '  float sd = dot(d, uSunDir);',
        '  col += uSunCol * pow(max(sd,0.0), 28.0) * 0.45;',
        '  col += uSunCol * smoothstep(0.99938, 0.99972, sd) * 1.15;',
        '  float md = dot(d, uMoonDir);',
        '  float moon = smoothstep(0.99952, 0.99984, md);',
        '  float bite = smoothstep(0.99952, 0.99984, dot(d, normalize(uMoonDir + vec3(0.017,0.006,0.0))));',
        '  col += uMoonTint * max(moon - bite*0.8, 0.0) * uNight * 1.15;',
        '  col += uMoonTint * pow(max(md,0.0), 180.0) * 0.10 * uNight;',
        '  vec3 sp = floor(d*210.0);',
        '  float h = hash3(sp);',
        '  float star = step(0.9962, h) * uNight * clamp(e*1.9 + 0.25, 0.0, 1.0);',
        '  float tw = 0.55 + 0.45*sin(uTime*1.7 + h*90.0);',
        '  col += vec3(0.82,0.86,1.0) * star * tw * (h-0.9962)/0.0038;',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'].join('\n');

      function buildSky() {
        skyU = {
          uZen: { value: new THREE.Color(0x5b90c3) }, uHor: { value: new THREE.Color(0xd9e0cf) },
          uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2) }, uSunCol: { value: new THREE.Color(0xfff4d8) },
          uMoonDir: { value: new THREE.Vector3(-0.3, -0.5, 0.2) }, uMoonTint: { value: new THREE.Color(0.92, 0.94, 1.0) },
          uNight: { value: 0 }, uTime: { value: 0 }
        };
        skyMesh = new THREE.Mesh(new THREE.SphereGeometry(60, 28, 18),
          new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false }));
        skyMesh.frustumCulled = false;
        skyMesh.renderOrder = -10;
      }

      // ---------- water ----------
      const WATER_VS = [
        'uniform float uTime; uniform float uAmp; uniform float uFlow;',
        'attribute float aShore;',
        'varying vec3 vWP; varying float vFog; varying vec2 vUvv; varying vec3 vN; varying float vShore;',
        'void main(){',
        '  vUvv = uv;',
        '  float bankEdge = uFlow > 0.5 ? pow(abs(uv.y*2.0 - 1.0), 3.0) : 0.0;',
        '  vShore = max(aShore, bankEdge);',
        '  vec4 wp = modelMatrix * vec4(position, 1.0);',
        '  float w1 = sin(wp.x*0.055 + uTime*1.35) + sin(wp.z*0.047 + uTime*1.05);',
        '  float w2 = sin((wp.x+wp.z)*0.021 - uTime*1.8);',
        '  float w3 = sin(wp.x*0.012 + uTime*0.55) * sin(wp.z*0.010 + uTime*0.47);',
        '  wp.y += (w1*0.5 + w2*0.4 + w3*1.3) * uAmp;',
        '  float dx = cos(wp.x*0.055 + uTime*1.35)*0.055*0.5 + cos((wp.x+wp.z)*0.021 - uTime*1.8)*0.021*0.4;',
        '  float dz = cos(wp.z*0.047 + uTime*1.05)*0.047*0.5 + cos((wp.x+wp.z)*0.021 - uTime*1.8)*0.021*0.4;',
        '  vN = normalize(vec3(-dx*uAmp*16.0, 1.0, -dz*uAmp*16.0));',
        '  vWP = wp.xyz;',
        '  vec4 mv = viewMatrix * wp;',
        '  vFog = -mv.z;',
        '  gl_Position = projectionMatrix * mv;',
        '}'].join('\n');
      const WATER_FS = [
        'uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSunDir; uniform vec3 uSunCol;',
        'uniform vec3 uFogCol; uniform float uFogNear; uniform float uFogFar; uniform float uNight; uniform float uFlow; uniform float uTime;',
        'varying vec3 vWP; varying float vFog; varying vec2 vUvv; varying vec3 vN; varying float vShore;',
        'void main(){',
        '  vec3 V = normalize(cameraPosition - vWP);',
        '  vec3 Nn = normalize(vN);',
        '  float fres = pow(1.0 - max(dot(V,Nn), 0.0), 2.4);',
        '  // detail earns its keep only near the eye: from altitude, water reads as tone',
        '  float camD = distance(cameraPosition, vWP);',
        '  float nearW = 1.0 - smoothstep(320.0, 850.0, camD);',
        '  float nearW2 = 1.0 - smoothstep(900.0, 2200.0, camD);',
        '  vec3 col = mix(uDeep, uShallow, clamp(0.30 + fres*0.65, 0.0, 1.0));',
        '  col = mix(col, uShallow*1.1, vShore*0.45);',
        '  col *= (0.8 + 0.45*max(uSunDir.y, 0.0));',
        '  float spec = pow(max(dot(reflect(-uSunDir, Nn), V), 0.0), 110.0);',
        '  col += uSunCol * spec * 1.1;',
        '  if(uFlow > 0.5){',
        '    float streak = smoothstep(0.72, 1.0, sin(vUvv.x*28.0 - uTime*2.5 + sin(vUvv.y*8.0)*1.6)*0.5 + 0.5);',
        '    col += vec3(0.9) * streak * 0.07 * nearW;',
        '  }',
        '  // foam where water worries the land — running with the current, not across it',
        '  float foamBand = smoothstep(0.62, 0.97, vShore);',
        '  float foamPat = uFlow > 0.5',
        '    ? 0.5 + 0.5*sin(vUvv.x*26.0 - uTime*2.2)',
        '    : 0.5 + 0.5*sin(vWP.x*0.32 + vWP.z*0.28 + uTime*1.0);',
        '  col = mix(col, vec3(0.9, 0.94, 0.92), foamBand * foamPat * 0.36 * (1.0 - uNight*0.75) * (uFlow > 0.5 ? nearW : nearW2));',
        '  // sun sparkle: fixed points that twinkle in place, and none on the rivers',
        '  float gh = fract(sin(dot(floor(vWP.xz*1.1), vec2(12.9898, 78.233)))*43758.55);',
        '  float glint = smoothstep(0.985, 1.0, gh) * max(sin(uTime*2.6 + gh*90.0), 0.0);',
        '  col += uSunCol * glint * 0.32 * max(uSunDir.y, 0.0) * (1.0 - uNight) * (1.0 - uFlow);',
        '  // the sky lies on the water',
        '  col = mix(col, uFogCol, fres*0.18);',
        '  col = mix(col, col*vec3(0.22,0.28,0.42) + vec3(0.01,0.02,0.05), uNight);',
        '  float f = smoothstep(uFogNear, uFogFar, vFog);',
        '  vec3 wfog = mix(uFogCol, vec3(0.52,0.60,0.62), 0.4);',
        '  col = mix(col, wfog, f);',
        '  float edge = smoothstep(2760.0, 3000.0, max(abs(vWP.x), abs(vWP.z)));',
        '  col = mix(col, vec3(0.04,0.04,0.05), edge*0.97);',
        '  gl_FragColor = vec4(col, 0.93);',
        '}'].join('\n');

      function makeWaterMaterial(amp, flow) {
        return new THREE.ShaderMaterial({
          uniforms: {
            uTime: WATERU.uTime, uSunDir: WATERU.uSunDir, uSunCol: WATERU.uSunCol,
            uFogCol: WATERU.uFogCol, uFogNear: WATERU.uFogNear, uFogFar: WATERU.uFogFar, uNight: WATERU.uNight,
            uAmp: { value: amp }, uFlow: { value: flow },
            uDeep: { value: new THREE.Color(PAL.water.deep) }, uShallow: { value: new THREE.Color(PAL.water.shallow) }
          },
          vertexShader: WATER_VS, fragmentShader: WATER_FS, transparent: true, depthWrite: false
        });
      }

      // ---------- terrain mesh ----------
      const _tc = { r: 0, g: 0, b: 0 }, _ta = { r: 0, g: 0, b: 0 };
      function nearestSettlement(x, z) {
        let best = null, bd = 1e18;
        for (const s of W.settlements) { const d = dist2d(x, z, s.x, s.z); if (d < bd) { bd = d; best = s; } }
        return { s: best, d: bd };
      }
      function terrainColor(x, z, h, out, outAut) {
        const P = W.noise;
        // jitter the biome lookup so cell boundaries wander organically (two scales)
        const jx = x + 30 * P.fbm(x * 0.012 + 7.3, z * 0.012 + 7.3, 2) + 15 * P.fbm(x * 0.033 + 3.1, z * 0.033 + 3.1, 2);
        const jz = z + 30 * P.fbm(x * 0.016 + 13.7, z * 0.016 + 13.7, 2) + 15 * P.fbm(x * 0.029 + 5.9, z * 0.029 + 5.9, 2);
        const gi = idx(Math.round(worldToGrid(jx)), Math.round(worldToGrid(jz)));
        const b = W.B[gi], m = W.M[gi];
        const n1 = 0.5 + 0.5 * P.fbm(x * 0.0045, z * 0.0045, 3);
        const n2 = P.fbm(x * 0.021 + 31, z * 0.021 + 31, 2);
        const n3 = P.fbm(x * 0.11 + 57, z * 0.11 + 57, 2);
        const n4 = P.fbm(x * 0.045 + 91, z * 0.045 + 91, 3);   // canopy-clump scale
        const sl = slopeAt(x, z);
        outAut.r = 0; outAut.g = 0; outAut.b = 0;
        const near = nearestSettlement(x, z);
        let painted = false;
        if (b === 7) { // river / lake / sea bed
          lerpHex(0x54604a, 0x3e5049, n1, out);
          const f = 0.75 + 0.25 * n1; out.r *= f; out.g *= f; out.b *= f;
          painted = true;
        } else if (b === 6) {
          lerpHex(PAL.sand[0], PAL.sand[1], n1, out); painted = true;
        } else if (b === 4) {
          lerpHex(PAL.rock[0], PAL.rock[1], n1, out);
          const hf = clamp01((h - 500) / 280);
          if (hf > 0) {
            lerpHex(0, 0, 0, _ta); lerpHex(PAL.peakRock[0], PAL.peakRock[1], n1, _ta);
            out.r = lerp(out.r, _ta.r, hf); out.g = lerp(out.g, _ta.g, hf); out.b = lerp(out.b, _ta.b, hf);
          }
          painted = true;
        } else if (b === 5) {
          lerpHex(PAL.marsh[0], PAL.marsh[1], n1, out);
          lerpHex(PAL.autMeadow[0], PAL.autMeadow[1], n1, outAut); painted = true;
        } else if (b === 2) {
          lerpHex(0x4a6636, 0x577440, n1, out);            // understory shadow
          const can = smooth(0.32 + 0.68 * n4) * 0.88;       // lit canopy clumps
          lerpHex(0x6d9444, 0x84ac52, n1, _ta);
          out.r = lerp(out.r, _ta.r, can); out.g = lerp(out.g, _ta.g, can); out.b = lerp(out.b, _ta.b, can);
          lerpHex(PAL.autForest[0], PAL.autForest[1], n1, outAut); painted = true;
        } else if (b === 3) {
          lerpHex(0x3d5c40, 0x486a46, n1, out);
          const can = smooth(0.32 + 0.68 * n4) * 0.8;
          lerpHex(0x577d4b, 0x648c52, n1, _ta);
          out.r = lerp(out.r, _ta.r, can); out.g = lerp(out.g, _ta.g, can); out.b = lerp(out.b, _ta.b, can);
          painted = true;
        }
        if (!painted) {
          // meadow / farmland
          let field = false;
          if (b === 1 && near.s) {
            const s = near.s;
            const fieldR = s.kind === 'capital' ? 650 : s.kind === 'town' ? 480 : 330;
            if (near.d < fieldR && near.d > s.R * 0.8 && sl < 0.15) {
              const cs = Math.cos(s.fieldAng), sn = Math.sin(s.fieldAng);
              const u = x * cs - z * sn, v = x * sn + z * cs;
              const hsh = (Math.sin(Math.floor(u / 74) * 127.1 + Math.floor(v / 52) * 311.7 + (W.seedNum % 1000) * 0.7) * 43758.5453);
              const hf = hsh - Math.floor(hsh);
              const crop = PAL.crops[Math.floor(hf * PAL.crops.length)];
              lerpHex(crop, crop, 0, out);
              const st = 0.93 + 0.07 * Math.sin(v * 0.6);
              out.r *= st; out.g *= st; out.b *= st;
              const eu = Math.abs(u / 74 - Math.round(u / 74)) * 74, ev = Math.abs(v / 52 - Math.round(v / 52)) * 52;
              if (Math.min(eu, ev) < 2.0) { out.r *= 0.62; out.g *= 0.72; out.b *= 0.58; }
              lerpHex(PAL.cropAut[0], PAL.cropAut[1], hf, outAut);
              field = true;
            }
          }
          if (!field) {
            lerpHex(PAL.meadow[0], PAL.meadow[1], n1, out);
            if (m < 0.48) {
              const dryF = clamp01((0.48 - m) * 2.4);
              lerpHex(PAL.meadowDry[0], PAL.meadowDry[1], n1, _ta);
              out.r = lerp(out.r, _ta.r, dryF); out.g = lerp(out.g, _ta.g, dryF); out.b = lerp(out.b, _ta.b, dryF);
            }
            lerpHex(PAL.autMeadow[0], PAL.autMeadow[1], n1, outAut);
          }
        }
        // cliffs on steep slopes
        if (sl > 0.5 && b !== 7) {
          const cf = smooth((sl - 0.5) / 0.4) * 0.85;
          lerpHex(PAL.cliff[0], PAL.cliff[1], n1, _ta);
          out.r = lerp(out.r, _ta.r, cf); out.g = lerp(out.g, _ta.g, cf); out.b = lerp(out.b, _ta.b, cf);
          outAut.r *= (1 - cf); outAut.g *= (1 - cf); outAut.b *= (1 - cf);
        }
        // trampled earth inside settlements
        if (near.s && b !== 7) {
          const s = near.s;
          if (near.d < s.R * 0.95) {
            const tf = smooth(1 - near.d / (s.R * 0.95)) * 0.42;
            lerpHex(PAL.trample[0], PAL.trample[1], n1, _ta);
            out.r = lerp(out.r, _ta.r, tf); out.g = lerp(out.g, _ta.g, tf); out.b = lerp(out.b, _ta.b, tf);
            outAut.r *= (1 - tf); outAut.g *= (1 - tf); outAut.b *= (1 - tf);
          }
          const sqR = s.kind === 'capital' ? 30 : s.kind === 'town' ? 17 : 9;
          if (near.d < sqR) {
            lerpHex(PAL.trample[1], 0xbfa87c, n1, _ta);
            out.r = lerp(out.r, _ta.r, 0.65); out.g = lerp(out.g, _ta.g, 0.65); out.b = lerp(out.b, _ta.b, 0.65);
            outAut.r *= 0.3; outAut.g *= 0.3; outAut.b *= 0.3;
          }
        }
        // permanent snowcaps
        if (h > 820) {
          const sf = clamp01((h - 820) / 230) * 0.9;
          out.r = lerp(out.r, 0.93, sf); out.g = lerp(out.g, 0.94, sf); out.b = lerp(out.b, 0.97, sf);
          outAut.r *= (1 - sf); outAut.g *= (1 - sf); outAut.b *= (1 - sf);
        }
        // painterly grain, coarse + fine
        const gf = 0.92 + 0.10 * n2 + 0.06 * n3;
        out.r = clamp01(out.r * gf); out.g = clamp01(out.g * gf); out.b = clamp01(out.b * gf);
        // the known world ends in darkness — but only at its very rim
        const edge = smooth((Math.max(Math.abs(x), Math.abs(z)) - 2750) / 240);
        if (edge > 0) {
          out.r = lerp(out.r, 0.045, edge * 0.96);
          out.g = lerp(out.g, 0.04, edge * 0.96);
          out.b = lerp(out.b, 0.05, edge * 0.96);
          outAut.r *= (1 - edge); outAut.g *= (1 - edge); outAut.b *= (1 - edge);
        }
      }
      function buildTerrainMesh() {
        const geo = new THREE.PlaneGeometry(W_SIZE, W_SIZE, RES - 1, RES - 1);
        geo.rotateX(-Math.PI / 2);
        const pos = geo.attributes.position;
        const nV = pos.count;
        const cols = new Float32Array(nV * 3), auts = new Float32Array(nV * 3), glows = new Float32Array(nV);
        for (let i = 0; i < nV; i++) {
          const x = pos.getX(i), z = pos.getZ(i);
          const y = hAt(x, z);
          pos.setY(i, y);
          terrainColor(x, z, y, _tc, _ta);
          cols[i * 3] = _tc.r; cols[i * 3 + 1] = _tc.g; cols[i * 3 + 2] = _tc.b;
          auts[i * 3] = _ta.r; auts[i * 3 + 1] = _ta.g; auts[i * 3 + 2] = _ta.b;
        }
        geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        geo.setAttribute('aAut', new THREE.BufferAttribute(auts, 3));
        geo.setAttribute('aGlow', new THREE.BufferAttribute(glows, 1));
        geo.computeVertexNormals();
        // baked relief: fixed-angle hillshade so terrain reads at any sun height
        const nrm = geo.attributes.normal;
        const LX = -0.45, LY = 0.78, LZ = -0.42, LL = Math.hypot(LX, LY, LZ);
        for (let i = 0; i < nV; i++) {
          const d = (nrm.getX(i) * LX + nrm.getY(i) * LY + nrm.getZ(i) * LZ) / LL;
          const f = 0.88 + 0.22 * clamp01(d);
          cols[i * 3] *= f; cols[i * 3 + 1] *= f; cols[i * 3 + 2] *= f;
        }
        const lim = W_SIZE / 2 - 10;
        for (let i = 0; i < nV; i++) {
          if (Math.abs(pos.getX(i)) > lim || Math.abs(pos.getZ(i)) > lim) pos.setY(i, pos.getY(i) - 90);
        }
        const m = new THREE.Mesh(geo, MAT.world);
        m.receiveShadow = true; m.castShadow = true; m.frustumCulled = false;
        scene.add(m);
        W.terrainMesh = m;
        // apron: beyond the map, only darkness
        const ap = new THREE.CircleGeometry(16000, 48);
        ap.rotateX(-Math.PI / 2);
        const apM = new THREE.Mesh(ap, new THREE.MeshBasicMaterial({ color: 0x0b0a0c, fog: false }));
        apM.position.y = -2.5;
        apM.frustumCulled = false;
        apM.renderOrder = -2;
        scene.add(apM);
      }

      // ---------- water meshes ----------
      function buildWater() {
        W.waterMats = [];
        function addWater(geo, amp, flow) {
          const mat = makeWaterMaterial(amp, flow);
          const mesh = new THREE.Mesh(geo, mat);
          mesh.renderOrder = 10; mesh.frustumCulled = false;
          scene.add(mesh);
          W.waterMats.push(mat);
          return mesh;
        }
        if (W.hasCoast) {
          // the sea stops at the world's rim like everything else
          const geo = new THREE.PlaneGeometry(W_SIZE * 1.04, W_SIZE * 1.04, 150, 150);
          geo.rotateX(-Math.PI / 2);
          geo.translate(0, SEA_Y, 0);
          // shore knowledge, baked per vertex, feeds the foam
          const sp2 = geo.attributes.position;
          const shoreA = new Float32Array(sp2.count);
          for (let i = 0; i < sp2.count; i++) {
            const h = hAt(sp2.getX(i), sp2.getZ(i));
            shoreA[i] = clamp01(1 + h / 5);
          }
          geo.setAttribute('aShore', new THREE.BufferAttribute(shoreA, 1));
          addWater(geo, 0.5, 0);
        }
        W.riverMeshes = [];
        W.rivers.forEach(rv => {
          const geo = riverGeo(rv);
          if (geo) {
            const mesh = addWater(geo, 0.09, 1);
            W.riverMeshes.push({ rv, mesh });
          }
        });
        if (W.lakes.length) {
          const posA = [], uvA = [], idxA = [];
          W.lakes.forEach(lake => {
            lake.cells.forEach(ci => {
              const ix = ci % N, iz = (ci / N) | 0;
              const x0 = gridToWorld(ix) - CELL * 0.55, x1 = gridToWorld(ix) + CELL * 0.55;
              const z0 = gridToWorld(iz) - CELL * 0.55, z1 = gridToWorld(iz) + CELL * 0.55;
              const y = lake.level - 0.15;
              const base = posA.length / 3;
              posA.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1);
              uvA.push(x0 * 0.03, z0 * 0.03, x1 * 0.03, z0 * 0.03, x1 * 0.03, z1 * 0.03, x0 * 0.03, z1 * 0.03);
              idxA.push(base, base + 2, base + 1, base, base + 3, base + 2);
            });
          });
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(posA, 3));
          geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
          geo.setIndex(idxA);
          addWater(geo, 0.12, 0);
        }
      }
      function riverGeo(rv, floodF) {
        let pts = resample(rv.pts, 14);
        if (pts.length < 3) return null;
        const wMul = 1 + (floodF || 0) * 0.55;
        // extend the mouth a little
        const last = pts[pts.length - 1], prev = pts[pts.length - 2];
        const tx = last.x - prev.x, tz = last.z - prev.z, tl = Math.hypot(tx, tz) || 1;
        pts.push({ x: last.x + tx / tl * 36, z: last.z + tz / tl * 36, w: last.w, y: Math.min(last.y, SEA_Y + 0.1) });
        const posA = [], uvA = [], idxA = [];
        let cum = 0;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
          let dx = b.x - a.x, dz = b.z - a.z;
          const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
          if (i > 0) cum += dist2d(p.x, p.z, pts[i - 1].x, pts[i - 1].z);
          const taper = i < 6 ? 0.25 + 0.75 * (i / 6) : 1;
          const hw = (p.w * 0.5 + 1.4) * taper * wMul;
          const y = (p.y !== undefined ? p.y : SEA_Y) + 0.05 + (floodF || 0) * 0.5;
          posA.push(p.x - dz * hw, y, p.z + dx * hw, p.x + dz * hw, y, p.z - dx * hw);
          uvA.push(cum / 36, 0, cum / 36, 1);
          if (i > 0) {
            const b0 = (i - 1) * 2;
            idxA.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3);
            idxA.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2); // both windings — cheap double-side
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(posA, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
        geo.setIndex(idxA);
        return geo;
      }

      // ---------- roads ----------
      function gbBoxRot(gb, ax, az, bx, bz, y0, h, w, colSide, colTop) {
        let tx = bx - ax, tz = bz - az;
        const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        const px = -tz * w / 2, pz = tx * w / 2;
        const A = [ax + px, y0, az + pz], B = [ax - px, y0, az - pz], C = [bx - px, y0, bz - pz], D = [bx + px, y0, bz + pz];
        const A1 = [A[0], y0 + h, A[2]], B1 = [B[0], y0 + h, B[2]], C1 = [C[0], y0 + h, C[2]], D1 = [D[0], y0 + h, D[2]];
        gbQuad(gb, A1, D1, C1, B1, colTop || colSide);       // top
        gbQuad(gb, A, B, B1, A1, shade(colSide, 0.92));     // end a
        gbQuad(gb, C, D, D1, C1, shade(colSide, 0.92));     // end b
        gbQuad(gb, D, A, A1, D1, colSide);                 // +perp side
        gbQuad(gb, B, C, C1, B1, shade(colSide, 0.88));     // -perp side
      }
      function ribbonInto(gb, ptsIn, w, ramp, yOff) {
        const pts = resample(ptsIn, 8);   // fine enough that the ribbon rides the ground instead of cutting through it
        if (pts.length < 2) return;
        const P = W.noise;
        const L = [], Lm = [], Rm = [], R = [];
        let lastDryY = null;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
          let dx = b.x - a.x, dz = b.z - a.z;
          const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
          const px = -dz, pz = dx;
          const gi = idx(Math.round(worldToGrid(p.x)), Math.round(worldToGrid(p.z)));
          const wet = W.waterMask[gi] === 1 || W.waterMask[gi] === 2;
          function yAt(xx, zz) {
            if (wet && lastDryY !== null) return lastDryY + 0.4;
            const y = hAt(xx, zz) + yOff;
            return y;
          }
          if (!wet) lastDryY = hAt(p.x, p.z) + yOff;
          const hw = w / 2, hm = w * 0.17;
          L.push([p.x + px * hw, yAt(p.x + px * hw, p.z + pz * hw), p.z + pz * hw]);
          Lm.push([p.x + px * hm, yAt(p.x + px * hm, p.z + pz * hm) + 0.05, p.z + pz * hm]);
          Rm.push([p.x - px * hm, yAt(p.x - px * hm, p.z - pz * hm) + 0.05, p.z - pz * hm]);
          R.push([p.x - px * hw, yAt(p.x - px * hw, p.z - pz * hw), p.z - pz * hw]);
        }
        for (let i = 1; i < pts.length; i++) {
          const n = 0.5 + 0.5 * P.fbm(pts[i].x * 0.01, pts[i].z * 0.01, 2);
          const edge = [lerp(hexRGB(ramp[0])[0], hexRGB(ramp[1])[0], n), lerp(hexRGB(ramp[0])[1], hexRGB(ramp[1])[1], n), lerp(hexRGB(ramp[0])[2], hexRGB(ramp[1])[2], n)];
          const mid = shade(edge, 0.86);
          gbQuad(gb, L[i - 1], L[i], Lm[i], Lm[i - 1], edge);
          gbQuad(gb, Lm[i - 1], Lm[i], Rm[i], Rm[i - 1], mid);
          gbQuad(gb, Rm[i - 1], Rm[i], R[i], R[i - 1], edge);
        }
      }
      function buildRoads() {
        if (W.roadsMesh) { scene.remove(W.roadsMesh); W.roadsMesh.geometry.dispose(); W.roadsMesh = null; }
        const gb = GB();
        const stone = hexRGB(PAL.bridge);
        W.roads.forEach(rd => {
          let run = [];
          const flush = () => { if (run.length > 1) ribbonInto(gb, run, rd.major ? 7.8 : 6.0, PAL.roadDirt, 0.50); run = []; };
          rd.pts.forEach(p => {
            let skip = !!p.bridge;
            if (!skip) for (const s of W.settlements) { if (dist2d(p.x, p.z, s.x, s.z) < s.R * 0.86) { skip = true; break; } }
            if (skip) flush(); else run.push(p);
          });
          flush();
        });
        W.settlements.forEach(s => {
          const ramp = s.kind === 'capital' ? PAL.roadCobble : PAL.roadDirt;
          s.streets.forEach(st => ribbonInto(gb, st.pts, st.w, ramp, 0.55));
        });
        // bridges
        W.bridges.forEach(br => {
          const a = br.a, b = br.b;
          const len = dist2d(a.x, a.z, b.x, b.z);
          const deckY = br.y !== undefined ? br.y : Math.max(hAt(a.x, a.z), hAt(b.x, b.z)) + 1.0;
          let tx = b.x - a.x, tz = b.z - a.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
          const ex = { x: a.x - tx * 3, z: a.z - tz * 3 }, ey = { x: b.x + tx * 3, z: b.z + tz * 3 };
          gbBoxRot(gb, ex.x, ex.z, ey.x, ey.z, deckY - 0.7, 0.7, 5.8, stone, shade(stone, 1.08));
          const px = -tz * 2.85, pz = tx * 2.85;
          gbBoxRot(gb, ex.x + px, ex.z + pz, ey.x + px, ey.z + pz, deckY, 1.0, 0.5, shade(stone, 0.94));
          gbBoxRot(gb, ex.x - px, ex.z - pz, ey.x - px, ey.z - pz, deckY, 1.0, 0.5, shade(stone, 0.94));
          const nP = Math.floor(len / 15);
          for (let i = 1; i <= nP; i++) {
            const t = i / (nP + 1);
            const mx = ex.x + (ey.x - ex.x) * t, mz = ex.z + (ey.z - ex.z) * t;
            const bed = hAt(mx, mz) - 1.5;
            gbBox(gb, mx, bed, mz, 2.0, deckY - 0.7 - bed, 3.2, shade(stone, 0.82), shade(stone, 0.82));
          }
        });
        const mesh = new THREE.Mesh(gbToGeometry(gb), MAT.road);
        mesh.receiveShadow = true; mesh.frustumCulled = false;
        scene.add(mesh);
        W.roadsMesh = mesh;
      }

      /* ---------- building archetypes ---------- */
      function wallColFor(tier, rng) {
        if (tier <= 1) return jit(rng, hexRGB(PAL.wattle), 0.06);
        if (tier === 2) return jit(rng, hexRGB(chance(rng, 0.7) ? PAL.plaster : PAL.plaster2), 0.05);
        return jit(rng, hexRGB(chance(rng, 0.6) ? PAL.stoneWall : PAL.stoneWall2), 0.05);
      }
      function roofColFor(tier, rng) {
        if (tier <= 1) return jit(rng, hexRGB(chance(rng, 0.6) ? PAL.thatch : PAL.thatch2), 0.07);
        if (tier === 2) return jit(rng, hexRGB(chance(rng, 0.6) ? PAL.shingle : PAL.shingle2), 0.07);
        return jit(rng, hexRGB(chance(rng, 0.6) ? PAL.slate : PAL.slate2), 0.06);
      }
      function addDoor(gb, x, wallZ, hgt) {
        const col = hexRGB(PAL.door);
        gbQuad(gb, [x - 0.55, 0, wallZ + 0.04], [x + 0.55, 0, wallZ + 0.04], [x + 0.55, hgt, wallZ + 0.04], [x - 0.55, hgt, wallZ + 0.04], col);
      }
      function addTimber(gb, sx, wallH, sz, rng) {
        const col = jit(rng, hexRGB(PAL.timber), 0.08);
        const zf = sz / 2 + 0.05;
        for (const yy of [0.15, wallH * 0.52, wallH - 0.2]) gbBox(gb, 0, yy, zf - 0.04, sx * 0.98, 0.14, 0.09, col, col);
        for (const xx of [-sx * 0.42, 0, sx * 0.42]) gbBox(gb, xx, 0.1, zf - 0.04, 0.13, wallH - 0.25, 0.09, col, col);
      }
      function addSign(gb, sx, wallH, sz, rng) {
        const col = jit(rng, hexRGB(pick(rng, PAL.canopyA)), 0.05);
        const arm = jit(rng, hexRGB(PAL.timber), 0.05);
        const x = sx * 0.36, zf = sz / 2;
        gbBox(gb, x, wallH - 0.45, zf + 0.35, 0.09, 0.09, 0.8, arm, arm);
        const z0 = zf + 0.45, z1 = zf + 0.75;
        gbQuad(gb, [x + 0.02, wallH - 1.2, z0], [x + 0.02, wallH - 1.2, z1], [x + 0.02, wallH - 0.55, z1], [x + 0.02, wallH - 0.55, z0], col);
        gbQuad(gb, [x - 0.02, wallH - 1.2, z1], [x - 0.02, wallH - 1.2, z0], [x - 0.02, wallH - 0.55, z0], [x - 0.02, wallH - 0.55, z1], shade(col, 0.85));
      }
      function windowRow(gb, count, y, sx, sz, rng, sides) {
        for (const side of sides) {
          for (let i = 0; i < count; i++) {
            const t = count === 1 ? 0 : (i / (count - 1) - 0.5);
            const ph = rr(rng, 0.15, 1);
            if (side === 'f') gbWindow(gb, t * sx * 0.5, y, sz / 2, 0.6, 0.85, 0, 1, ph);
            else if (side === 'b') gbWindow(gb, t * sx * 0.5, y, -sz / 2, 0.6, 0.85, 0, -1, ph);
            else if (side === 'l') gbWindow(gb, -sx / 2, y, t * sz * 0.55, 0.6, 0.85, -1, 0, ph);
            else gbWindow(gb, sx / 2, y, t * sz * 0.55, 0.6, 0.85, 1, 0, ph);
          }
        }
      }
      function addChimney(gb, x, y, z, s, rng) {
        const col = jit(rng, hexRGB(PAL.stoneWall2), 0.06);
        gbBox(gb, x, y, z, s, 1.7, s, col, shade(col, 0.5));
      }
      function buildArch(t, tier, rng) {
        const gb = GB();
        let dims;
        const cw = wallColFor(tier, rng), cr = roofColFor(tier, rng);
        const F = 1.15; // foundation depth
        switch (t) {
          case ARCH.HOUSE: {
            const sx = rr(rng, 4.6, 6.4), sz = rr(rng, 5.6, 7.6), wh = 2.5 + tier * 0.35, rh = rr(rng, 1.9, 2.7);
            gbBox(gb, 0, -F, 0, sx, wh + F, sz, cw);
            gbGableRoof(gb, 0, wh, 0, sx, sz, rh, cr, shade(cw, 0.96));
            addDoor(gb, rr(rng, -0.6, 0.6), sz / 2, 1.9);
            windowRow(gb, ri(rng, 1, 2), wh - 0.95, sx, sz, rng, tier >= 2 ? ['f', 'l', 'r'] : ['f']);
            if (tier >= 2) addChimney(gb, 0, wh + rh - 0.75, rr(rng, -0.3, 0.3) * sz * 0.5, 0.55, rng);
            if (tier === 2) addTimber(gb, sx, wh, sz, rng);
            dims = { sx, sz, h: wh + rh, col: cr };
            break;
          }
          case ARCH.LONGHOUSE: {
            const sx = rr(rng, 5, 6), sz = rr(rng, 11, 15), wh = 2.2 + tier * 0.25, rh = rr(rng, 2.5, 3.2);
            const rc = tier >= 3 ? cr : jit(rng, hexRGB(PAL.thatch), 0.07);
            gbBox(gb, 0, -F, 0, sx, wh + F, sz, cw);
            gbGableRoof(gb, 0, wh, 0, sx, sz, rh, rc, shade(cw, 0.96));
            addDoor(gb, 0, sz / 2, 1.9);
            windowRow(gb, 2, wh - 0.8, sx, sz, rng, ['l', 'r']);
            dims = { sx, sz, h: wh + rh, col: rc };
            break;
          }
          case ARCH.SHOP: {
            const sx = rr(rng, 5, 6.6), sz = rr(rng, 6, 7.8), wh = 2.7 + tier * 0.35, rh = rr(rng, 1.9, 2.5);
            gbBox(gb, 0, -F, 0, sx, wh + F, sz, cw);
            gbGableRoof(gb, 0, wh, 0, sx, sz, rh, cr, shade(cw, 0.96));
            addDoor(gb, -sx * 0.2, sz / 2, 2.0);
            gbWindow(gb, sx * 0.22, 1.5, sz / 2, 1.1, 1.0, 0, 1, rr(rng, 0.2, 1));
            windowRow(gb, 1, wh - 0.8, sx, sz, rng, ['l', 'r']);
            addSign(gb, sx, wh, sz, rng);
            if (tier >= 2) { addTimber(gb, sx, wh, sz, rng); addChimney(gb, 0, wh + rh - 0.75, -sz * 0.2, 0.55, rng); }
            dims = { sx, sz, h: wh + rh, col: cr };
            break;
          }
          case ARCH.SMITHY: {
            const sx = rr(rng, 5.4, 6.6), sz = rr(rng, 6.5, 8), wh = 2.6 + tier * 0.3, rh = rr(rng, 1.8, 2.3);
            const sw = shade(cw, 0.72);
            gbBox(gb, 0, -F, 0, sx, wh + F, sz, sw);
            gbGableRoof(gb, 0, wh, 0, sx, sz, rh, shade(cr, 0.85), shade(sw, 0.96));
            addDoor(gb, 0, sz / 2, 2.1);
            gbWindow(gb, -sx * 0.28, 1.0, sz / 2, 0.9, 1.1, 0, 1, 0.95);
            addChimney(gb, sx * 0.25, wh + rh - 0.6, -sz * 0.25, 0.95, rng);
            dims = { sx, sz, h: wh + rh + 1, col: shade(cr, 0.85) };
            break;
          }
          case ARCH.MILL: {
            const sx = 6.2, sz = 7.8, wh = 3.4, rh = 2.4;
            gbBox(gb, 0, -F, 0, sx, wh + F, sz, cw);
            gbGableRoof(gb, 0, wh, 0, sx, sz, rh, cr, shade(cw, 0.96));
            addDoor(gb, 0, sz / 2, 2.0);
            windowRow(gb, 2, wh - 0.9, sx, sz, rng, ['f']);
            dims = { sx, sz, h: wh + rh, col: cr };
            break;
          }
          case ARCH.GRANARY: {
            const w = rr(rng, 3.4, 4.0);
            const post = jit(rng, hexRGB(PAL.timber), 0.06);
            for (const px of [-1, 1]) for (const pz of [-1, 1])
              gbBox(gb, px * (w / 2 - 0.3), -0.7, pz * (w / 2 - 0.3), 0.42, 1.7, 0.42, post);
            const body = jit(rng, hexRGB(0xb8a06a), 0.07);
            gbBox(gb, 0, 1.0, 0, w, 2.5, w - 0.2, body, body, { bottom: true });
            gbPyramidRoof(gb, 0, 3.5, 0, w, w - 0.2, 1.8, roofColFor(1, rng));
            dims = { sx: w, sz: w, h: 5.3, col: body };
            break;
          }
          case ARCH.TAVERN: {
            const sx = rr(rng, 7.5, 9), sz = rr(rng, 8, 10.5), wh = 2.8;
            gbBox(gb, 0, -F, 0, sx, wh + F, sz, cw);
            let topY = wh;
            if (tier >= 2) {
              const cw2 = jit(rng, hexRGB(PAL.plaster), 0.05);
              gbBox(gb, 0, wh, 0, sx + 0.7, 2.5, sz + 0.5, cw2);
              addTimber(gb, sx + 0.7, 2.4, sz + 0.5, rng);
              topY = wh + 2.5;
              windowRow(gb, 3, wh + 1.4, sx + 0.7, sz + 0.5, rng, ['f', 'l', 'r']);
            }
            const rh = rr(rng, 2.2, 2.8);
            gbGableRoof(gb, 0, topY, 0, sx + (tier >= 2 ? 0.7 : 0), sz + (tier >= 2 ? 0.5 : 0), rh, cr, shade(cw, 0.96));
            addDoor(gb, 0, sz / 2 + (tier >= 2 ? 0.25 : 0), 2.1);
            windowRow(gb, 2, 1.7, sx, sz, rng, ['f', 'l', 'r']);
            addSign(gb, sx, wh, sz + (tier >= 2 ? 0.5 : 0), rng);
            addChimney(gb, sx * 0.2, topY + rh - 0.7, 0, 0.7, rng);
            dims = { sx, sz, h: topY + rh, col: cr };
            break;
          }
          case ARCH.TEMPLE: {
            const naveW = 7, naveL = 11, wh = 4.2 + tier * 0.5;
            const cwt = tier >= 3 ? jit(rng, hexRGB(PAL.stoneWall), 0.04) : cw;
            gbBox(gb, 0, -F, 1.4, naveW, wh + F, naveL, cwt);
            gbGableRoof(gb, 0, wh, 1.4, naveW, naveL, 3.4, cr, shade(cwt, 0.94));
            const tH = 8 + tier * 1.6;
            gbBox(gb, 0, -F, -5.6, 3.8, tH + F, 3.8, shade(cwt, 0.94));
            gbPyramidRoof(gb, 0, tH, -5.6, 3.9, 3.9, 3.4, cr, 0.35);
            gbBox(gb, 0, tH + 3.3, -5.6, 0.22, 1.1, 0.22, jit(rng, hexRGB(0xc9a227), 0.05));
            addDoor(gb, 0, 1.4 + naveL / 2, 2.6);
            for (const sd of [-1, 1]) for (let i = 0; i < 3; i++)
              gbWindow(gb, sd * naveW / 2, wh - 1.6, 1.4 + (i - 1) * naveL * 0.3, 0.55, 1.7, sd, 0, rr(rng, 0.2, 1));
            gbWindow(gb, 0, tH - 1.4, -5.6 + 1.9, 0.5, 0.9, 0, 1, rr(rng, 0.2, 1));
            dims = { sx: naveW, sz: naveL + 6, h: tH + 4, col: cr };
            break;
          }
          case ARCH.WAREHOUSE: {
            const sx = rr(rng, 7.5, 8.5), sz = rr(rng, 13, 16), wh = 3.5, rh = 2.1;
            gbBox(gb, 0, -F, 0, sx, wh + F, sz, cw);
            gbGableRoof(gb, 0, wh, 0, sx, sz, rh, cr, shade(cw, 0.96));
            const col = hexRGB(PAL.door);
            gbQuad(gb, [-1.3, 0, sz / 2 + 0.04], [1.3, 0, sz / 2 + 0.04], [1.3, 2.6, sz / 2 + 0.04], [-1.3, 2.6, sz / 2 + 0.04], col);
            windowRow(gb, 3, wh - 0.6, sx, sz, rng, ['l', 'r']);
            dims = { sx, sz, h: wh + rh, col: cr };
            break;
          }
          case ARCH.TOWER: {
            const r = rr(rng, 2.1, 2.5), h = 9 + tier * 1.6;
            const cst = jit(rng, hexRGB(PAL.wallStone), 0.05);
            gbCylinder(gb, 0, -F, 0, r, h + F, 9, cst);
            gbCone(gb, 0, h, 0, r + 0.7, 3.2, 9, roofColFor(3, rng));
            addDoor(gb, 0, r, 1.9);
            for (let i = 0; i < 3; i++) gbWindow(gb, 0, 3 + i * 2.4, r, 0.35, 0.8, 0, 1, i === 2 ? rr(rng, 0.2, 1) : 0);
            dims = { sx: r * 2, sz: r * 2, h: h + 3, col: cst };
            break;
          }
          case ARCH.KEEP: {
            const cst = jit(rng, hexRGB(PAL.keepStone), 0.04);
            gbBox(gb, 0, -1.6, 0, 15, 12.1, 11, cst, shade(cst, 1.05));
            gbBox(gb, 0, 10.5, 0, 10, 6, 8, shade(cst, 0.97), shade(cst, 1.05));
            // crenellations
            for (let i = 0; i < 6; i++) {
              gbBox(gb, -5 + i * 2, 16.5, 4.1, 0.9, 1.0, 0.6, cst);
              gbBox(gb, -5 + i * 2, 16.5, -4.1, 0.9, 1.0, 0.6, cst);
            }
            for (const tx of [-6.8, 6.8]) for (const tz of [-4.8, 4.8]) {
              gbCylinder(gb, tx, -1.6, tz, 2.1, 19.6, 8, shade(cst, 0.95));
              gbCone(gb, tx, 18, tz, 2.7, 2.8, 8, roofColFor(3, rng));
            }
            addDoor(gb, 0, 5.5, 3.2);
            for (let i = 0; i < 4; i++) {
              gbWindow(gb, -4.5 + i * 3, 7.5, 5.5, 0.5, 1.1, 0, 1, rr(rng, 0.2, 1));
              gbWindow(gb, -3 + i * 2, 13.5, 4.0, 0.5, 1.0, 0, 1, rr(rng, 0.2, 1));
            }
            // banner
            const pole = hexRGB(PAL.timber);
            gbBox(gb, 0, 16.5, 0, 0.2, 6, 0.2, pole);
            const ban = jit(rng, hexRGB(0x8c2f2f), 0.05);
            gbQuad(gb, [0.12, 22.2, 0], [1.7, 22.0, 0.35], [1.7, 20.6, 0.35], [0.12, 20.9, 0], ban);
            gbQuad(gb, [0.12, 20.9, 0], [1.7, 20.6, 0.35], [1.7, 22.0, 0.35], [0.12, 22.2, 0], shade(ban, 0.85));
            dims = { sx: 16, sz: 12, h: 21, col: cst };
            break;
          }
          case ARCH.UNIVERSITY: {
            const sx = 10, sz = 10, wh = 7;
            const cst = jit(rng, hexRGB(PAL.plaster), 0.05);
            gbBox(gb, 0, -F, 0, sx, wh + F, sz, cst);
            gbPyramidRoof(gb, 0, wh, 0, sx, sz, 4.5, cr, 0.4);
            gbCylinder(gb, 0, wh, 0, 1.8, 5, 8, cst);
            gbCone(gb, 0, wh + 5, 0, 2.2, 3.5, 8, cr);
            addDoor(gb, 0, sz / 2, 2.8);
            for (let i = 0; i < 3; i++) {
              gbWindow(gb, -2.5 + i * 2.5, 3, sz / 2, 0.6, 1.2, 0, 1, rr(rng, 0.2, 1));
              gbWindow(gb, -2.5 + i * 2.5, 5.5, sz / 2, 0.6, 1.2, 0, 1, rr(rng, 0.2, 1));
            }
            dims = { sx, sz, h: wh + 8.5, col: cst };
            break;
          }
          case ARCH.ARENA: {
            const r = 9, h = 5;
            const cst = jit(rng, hexRGB(PAL.wallStone), 0.05);
            gbCylinder(gb, 0, -F, 0, r, h + F, 12, cst, shade(cst, 0.8));
            gbCylinder(gb, 0, h - 0.1, 0, r - 1.5, 0.2, 12, shade(cst, 0.2), shade(cst, 0.15));
            gbBox(gb, 0, -F, r - 0.5, 3.5, 6, 2, cst);
            gbGableRoof(gb, 0, 6, r - 0.5, 3.5, 2, 1.5, cr, cst);
            addDoor(gb, 0, r + 0.5, 3.2);
            dims = { sx: r * 2, sz: r * 2, h: h + 2.5, col: cst };
            break;
          }
          default: {
            gbBox(gb, 0, -F, 0, 5, 3 + F, 5, cw);
            gbGableRoof(gb, 0, 3, 0, 5, 5, 2, cr, cw);
            dims = { sx: 5, sz: 5, h: 5, col: cr };
          }
        }
        return { gb, dims };
      }
      function archVariant(t, tier, rng) {
        const key = t * 10 + tier;
        let arr = ARCH_CACHE.get(key);
        if (!arr) { arr = []; ARCH_CACHE.set(key, arr); }
        if (arr.length < 4) { const v = buildArch(t, tier, rng); arr.push(v); return v; }
        return arr[(rng() * arr.length) | 0];
      }
      function buildingGroundY(x, z) {
        let mn = 1e9;
        for (const [dx, dz] of [[0, 0], [3, 3], [-3, 3], [3, -3], [-3, -3]]) mn = Math.min(mn, hAt(x + dx, z + dz));
        return mn + 0.06;
      }

      // ---------- settlement meshes ----------
      function buildWalls(s, hi, lo, rng) {
        const pts = s.wall, n = pts.length;
        let cst = jit(rng, hexRGB(PAL.wallStone), 0.03);
        if (s.historyTags && s.historyTags.besieged > 10) cst = jit(rng, hexRGB(0x4a433d), 0.03);
        const gateDone = new Set();
        for (let i = 0; i < n; i++) {
          const a = pts[i], b = pts[(i + 1) % n];
          const midA = Math.atan2((a.z + b.z) / 2 - s.z, (a.x + b.x) / 2 - s.x);
          let isGate = false, gi = -1;
          s.gates.forEach((g, k) => {
            let dd = Math.abs(midA - g);
            dd = Math.min(dd, Math.PI * 2 - dd);
            if (dd < 0.13) { isGate = true; gi = k; }
          });
          if (isGate) {
            if (gateDone.has(gi)) continue;
            gateDone.add(gi);
            const gx = (a.x + b.x) / 2, gz = (a.z + b.z) / 2;
            const gy = hAt(gx, gz);
            let tx = b.x - a.x, tz = b.z - a.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
            for (const sd of [-1, 1]) {
              const cx = gx + tx * sd * 4.2, cz = gz + tz * sd * 4.2;
              gbCylinder(hi, cx, gy - 1.5, cz, 2.4, 10.5, 8, cst);
              gbCone(hi, cx, gy + 9, cz, 3.0, 2.6, 8, roofColFor(3, rng));
              gbCylinder(lo, cx, gy - 1.5, cz, 2.4, 10.5, 6, cst);
            }
            gbBoxRot(hi, gx - tx * 4.2, gz - tz * 4.2, gx + tx * 4.2, gz + tz * 4.2, gy + 4.8, 2.4, 2.6, cst);
            continue;
          }
          const ya = hAt(a.x, a.z), yb = hAt(b.x, b.z);
          if (ya < 0.7 && yb < 0.7) continue;   // the wall does not march into the sea
          const y0 = Math.min(ya, yb) - 1.6, top = Math.max(ya, yb) + 5.4;
          gbBoxRot(hi, a.x, a.z, b.x, b.z, y0, top - y0, 2.1, cst, shade(cst, 1.06));
          gbBoxRot(lo, a.x, a.z, b.x, b.z, y0, top - y0, 2.1, cst);
          // merlons
          const segl = dist2d(a.x, a.z, b.x, b.z);
          const nM = Math.floor(segl / 2.6);
          for (let k = 1; k < nM; k++) {
            const tt = k / nM;
            gbBox(hi, a.x + (b.x - a.x) * tt, top, a.z + (b.z - a.z) * tt, 0.85, 0.85, 0.85, cst);
          }
          if (i % 4 === 0) {
            gbCylinder(hi, a.x, y0, a.z, 2.9, top - y0 + 2.4, 8, shade(cst, 0.96));
            gbCone(hi, a.x, top + 2.3, a.z, 3.5, 2.6, 8, roofColFor(3, rng));
            gbCylinder(lo, a.x, y0, a.z, 2.9, top - y0 + 2.4, 6, cst);
          }
        }
      }
      function propInto(gb, p, rng) {
        const y = hAt(p.x, p.z);
        if (p.t === 'well') {
          const cst = jit(rng, hexRGB(PAL.stoneWall2), 0.05);
          gbCylinder(gb, p.x, y, p.z, 1.05, 0.85, 7, cst, shade(cst, 0.6));
          const post = hexRGB(PAL.timber);
          gbBox(gb, p.x - 0.9, y, p.z, 0.14, 2.1, 0.14, post);
          gbBox(gb, p.x + 0.9, y, p.z, 0.14, 2.1, 0.14, post);
          gbGableRoof(gb, p.x, y + 2.1, p.z, 2.1, 1.6, 0.6, roofColFor(2, rng), post, 0.15);
        } else if (p.t === 'stall') {
          const post = hexRGB(PAL.timber);
          const cA = jit(rng, hexRGB(p.col), 0.04), cB = hexRGB(PAL.canopyB);
          const local = GB();
          for (const px of [-1.1, 1.1]) for (const pz of [-0.8, 0.8])
            gbBox(local, px, 0, pz, 0.12, 2.0, 0.12, post);
          gbBox(local, 0, 0.75, 0, 2.3, 0.12, 1.7, shade(post, 1.15));
          for (let k = 0; k < 4; k++) {
            const x0 = -1.25 + k * 0.625, x1 = x0 + 0.625;
            const col = k % 2 ? cB : cA;
            gbQuad(local, [x0, 2.0, 1.05], [x1, 2.0, 1.05], [x1, 2.35, 0], [x0, 2.35, 0], col);
            gbQuad(local, [x0, 2.35, 0], [x1, 2.35, 0], [x1, 2.0, -1.05], [x0, 2.0, -1.05], shade(col, 0.93));
          }
          gbBox(local, 0.4, 0.87, 0.2, 0.6, 0.5, 0.6, jit(rng, hexRGB(0x9a7b4f), 0.1));
          gbAppend(gb, local, p.x, y, p.z, p.ry || 0, 1);
        } else if (p.t === 'hay') {
          const hc = jit(rng, hexRGB(0xc2a052), 0.08);
          gbCone(gb, p.x, y - 0.1, p.z, rr(rng, 1.1, 1.5), rr(rng, 1.5, 2.1), 7, hc);
        } else if (p.t === 'barrel') {
          const bc = jit(rng, hexRGB(0x7a5c3a), 0.08);
          gbCylinder(gb, p.x, y, p.z, 0.42, 0.95, 6, bc, shade(bc, 1.25));
          if (chance(rng, 0.5)) gbCylinder(gb, p.x + 0.8, y, p.z + 0.3, 0.42, 0.95, 6, shade(bc, 0.92), shade(bc, 1.2));
        } else if (p.t === 'fence') {
          const fc = jit(rng, hexRGB(PAL.timber), 0.1);
          const dx = Math.cos(p.ry), dz = Math.sin(p.ry), L = rr(rng, 3.5, 6);
          const ax = p.x - dx * L / 2, az = p.z - dz * L / 2, bx = p.x + dx * L / 2, bz = p.z + dz * L / 2;
          const nP = Math.max(2, Math.round(L / 1.7));
          for (let k = 0; k <= nP; k++) {
            const tt = k / nP;
            const fx = ax + (bx - ax) * tt, fz = az + (bz - az) * tt;
            gbBox(gb, fx, hAt(fx, fz) - 0.15, fz, 0.13, 1.25, 0.13, fc);
          }
          gbBoxRot(gb, ax, az, bx, bz, y + 0.55, 0.09, 0.07, fc);
          gbBoxRot(gb, ax, az, bx, bz, y + 0.95, 0.09, 0.07, fc);
        } else if (p.t === 'tree') {
          const local = GB();
          gbCylinder(local, 0, 0, 0, 0.3, 2.6, 5, hexRGB(PAL.trunk));
          gbBlobOct(local, 0, 3.4, 0, 2.4, 2.1, 2.4, hexRGB(PAL.decLo), hexRGB(PAL.decHi), hexRGB(PAL.decAutLo), hexRGB(PAL.decAutHi), rr(rng, 0, 3));
          gbAppend(gb, local, p.x, y - 0.2, p.z, p.ry || 0, rr(rng, 0.85, 1.25));
        } else if (p.t === 'pennant') {
          const post = jit(rng, hexRGB(PAL.timber), 0.08);
          gbBox(gb, p.x, y, p.z, 0.11, 3.8, 0.11, post);
          const fc = jit(rng, hexRGB(p.col || 0x8c2f2f), 0.05);
          gbTri(gb, p.x + 0.06, y + 3.75, p.z, p.x + 0.06, y + 3.35, p.z, p.x + 1.0, y + 3.55, p.z + 0.1, fc);
          gbTri(gb, p.x + 0.06, y + 3.35, p.z, p.x + 0.06, y + 3.75, p.z, p.x + 1.0, y + 3.55, p.z + 0.1, shade(fc, 0.85));
        }
      }
      function buildPier(s, hi, lo, rng) {
        // find shortest direction to open sea
        let bestA = null, bestD = 1e9;
        for (let k = 0; k < 28; k++) {
          const a = k / 28 * Math.PI * 2;
          for (let r = s.R * 0.3; r < s.R + 500; r += 14) {
            const px = s.x + Math.cos(a) * r, pz = s.z + Math.sin(a) * r;
            if (hAt(px, pz) < 0) {
              if (r < bestD) { bestD = r; bestA = a; }
              break;
            }
          }
        }
        if (bestA === null) return;
        let r0 = bestD;
        while (r0 > 10 && hAt(s.x + Math.cos(bestA) * (r0 - 4), s.z + Math.sin(bestA) * (r0 - 4)) < 0.4) r0 -= 4;
        const sx = s.x + Math.cos(bestA) * (r0 - 6), sz0 = s.z + Math.sin(bestA) * (r0 - 6);
        const ex = s.x + Math.cos(bestA) * (bestD + 34), ez = s.z + Math.sin(bestA) * (bestD + 34);
        s.pierEnd = { x: ex, z: ez }; s.pierOut = bestA;
        const plank = jit(rng, hexRGB(0x8a6d47), 0.05);
        gbBoxRot(hi, sx, sz0, ex, ez, SEA_Y + 0.55, 0.35, 3.2, shade(plank, 0.9), plank);
        gbBoxRot(lo, sx, sz0, ex, ez, SEA_Y + 0.55, 0.35, 3.2, plank);
        const segn = Math.floor(dist2d(sx, sz0, ex, ez) / 5.5);
        for (let i = 0; i <= segn; i++) {
          const t = i / segn;
          const px = sx + (ex - sx) * t, pz = sz0 + (ez - sz0) * t;
          gbBox(hi, px, SEA_Y - 2.4, pz, 0.34, 3.1, 0.34, hexRGB(PAL.timber));
        }
        const hull = jit(rng, hexRGB(0x5c4530), 0.06);
        const perp = bestA + Math.PI / 2;
        for (const sd of [-1, 1]) {
          const bx2 = ex + Math.cos(perp) * sd * 4.2, bz2 = ez + Math.sin(perp) * sd * 4.2;
          const local = GB();
          gbBox(local, 0, 0, 0, 1.25, 0.6, 3.6, hull, shade(hull, 1.35));
          gbAppend(hi, local, bx2, SEA_Y + 0.05, bz2, rr(rng, 0, 6.28), 1);
        }
      }
      function buildSettlementMeshes(s) {
        if (s.meshHi) { scene.remove(s.meshHi); s.meshHi.geometry.dispose(); s.meshHi = null; }
        if (s.meshLo) { scene.remove(s.meshLo); s.meshLo.geometry.dispose(); s.meshLo = null; }
        const rng = W.rng.det;
        const hi = GB(), lo = GB();
        s.buildings.forEach(b => {
          const v = archVariant(b.t, b.tier, rng);
          const gy = buildingGroundY(b.x, b.z);
          let charred = false;
          if (s.historyTags && (s.historyTags.fire > 20 || s.historyTags.plague > 30) && rng() < 0.15) {
            charred = true;
          }
          if (charred) {
            const local = GB();
            gbBox(local, 0, 0, 0, v.dims.sx * b.sc, v.dims.h * b.sc * 0.4, v.dims.sz * b.sc, hexRGB(0x2b2521), hexRGB(0x241f1b));
            gbAppend(hi, local, b.x, gy, b.z, b.ry, 1);
          } else {
            gbAppend(hi, v.gb, b.x, gy, b.z, b.ry, b.sc);
            gbBox(lo, b.x, gy, b.z, v.dims.sx * b.sc, v.dims.h * b.sc, v.dims.sz * b.sc, shade(v.dims.col, 0.9), v.dims.col);
          }
        });
        if (s.historyTags && s.historyTags.trade > 50) {
          for (let k = 0; k < Math.min(20, s.historyTags.trade / 10); k++) {
            const local = GB();
            const col = pick(rng, PAL.canopyA);
            gbBox(local, 0, 0.4, 0, 1.2, 0.1, 1.2, hexRGB(col), hexRGB(col));
            gbBox(local, -0.5, 0, -0.5, 0.1, 0.4, 0.1, hexRGB(PAL.timber));
            gbBox(local, 0.5, 0, 0.5, 0.1, 0.4, 0.1, hexRGB(PAL.timber));
            gbAppend(hi, local, s.x + rr(rng, -s.R * 0.6, s.R * 0.6), s.y, s.z + rr(rng, -s.R * 0.6, s.R * 0.6), rr(rng, 0, 3.14), 1);
          }
        }
        if (s.wall) buildWalls(s, hi, lo, rng);
        s.props.forEach(p => propInto(hi, p, rng));
        // char and rubble where roofs once stood
        if (s.ruins) s.ruins.forEach(r2 => {
          const local = GB();
          gbBlobOct(local, 0, 0.45, 0, 2.2, 0.75, 1.8, hexRGB(0x1f1b18), hexRGB(0x353029), [0, 0, 0], [0, 0, 0], rr(rng, 0, 3));
          gbBox(local, rr(rng, -1, 1), 0, rr(rng, -1, 1), 0.18, rr(rng, 1.2, 2.4), 0.18, hexRGB(0x241f1b));
          gbBox(local, rr(rng, -1.2, 1.2), 0, rr(rng, -0.8, 0.8), 0.15, rr(rng, 0.7, 1.5), 0.15, hexRGB(0x2b2521));
          gbAppend(hi, local, r2.x, hAt(r2.x, r2.z), r2.z, r2.ry || 0, 1);
        });
        if (s.harbor && W.hasCoast) buildPier(s, hi, lo, rng);
        s.meshHi = new THREE.Mesh(gbToGeometry(hi), MAT.world);
        s.meshHi.castShadow = true; s.meshHi.receiveShadow = true;
        s.meshLo = new THREE.Mesh(gbToGeometry(lo), MAT.world);
        s.meshLo.castShadow = true; s.meshLo.visible = false;
        scene.add(s.meshHi); scene.add(s.meshLo);
      }
      function buildWild() {
        const rng = W.rng.det;
        const gb = GB();
        W.towers.forEach(t => {
          const v = buildArch(ARCH.TOWER, 2, rng);
          gbAppend(gb, v.gb, t.x, hAt(t.x, t.z) + 0.05, t.z, rng() * 6.28, 1);
        });
        if (gb.p.length) {
          const mesh = new THREE.Mesh(gbToGeometry(gb), MAT.world);
          mesh.castShadow = true; mesh.receiveShadow = true;
          scene.add(mesh);
        }
      }

      // ---------- flora ----------
      function treeTemplateDec() {
        const gb = GB();
        gbCylinder(gb, 0, 0, 0, 0.36, 3.0, 5, hexRGB(PAL.trunk));
        gbBlobOct(gb, 0, 4.1, 0, 3.1, 2.7, 3.1, hexRGB(PAL.decLo), hexRGB(PAL.decHi), hexRGB(PAL.decAutLo), hexRGB(PAL.decAutHi), 0.4);
        gbBlobOct(gb, 1.2, 5.3, 0.6, 1.9, 1.7, 1.9, hexRGB(PAL.decLo), hexRGB(PAL.decHi), hexRGB(PAL.decAutLo), hexRGB(PAL.decAutHi), 1.1);
        return gbToGeometry(gb);
      }
      function treeTemplatePine() {
        const gb = GB();
        gbCylinder(gb, 0, 0, 0, 0.3, 2.0, 5, hexRGB(PAL.trunkB));
        gbCone(gb, 0, 1.6, 0, 2.3, 3.2, 7, hexRGB(PAL.pineLo));
        gbCone(gb, 0, 3.6, 0, 1.7, 2.8, 7, hexRGB(PAL.pineHi));
        gbCone(gb, 0, 5.6, 0, 1.1, 2.3, 7, hexRGB(PAL.pineHi));
        return gbToGeometry(gb);
      }
      function gbBlobOct(gb, cx, cy, cz, rx, ry, rz, colLo, colHi, autLo, autHi, ph) {
        const eq = [];
        for (let i = 0; i < 4; i++) {
          const a = i / 4 * Math.PI * 2 + ph;
          eq.push([cx + Math.cos(a) * rx, cy, cz + Math.sin(a) * rz]);
        }
        const vt = [cx, cy + ry, cz], vb = [cx, cy - ry * 0.85, cz];
        const mid = [(colLo[0] + colHi[0]) / 2, (colLo[1] + colHi[1]) / 2, (colLo[2] + colHi[2]) / 2];
        const midA = [(autLo[0] + autHi[0]) / 2, (autLo[1] + autHi[1]) / 2, (autLo[2] + autHi[2]) / 2];
        function tri3(a, b, c, ca, cb, cc, aa, ab, ac) {
          gb.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
          gb.c.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
          gb.g.push(0, 0, 0);
          gb.a.push(aa[0], aa[1], aa[2], ab[0], ab[1], ab[2], ac[0], ac[1], ac[2]);
        }
        for (let i = 0; i < 4; i++) {
          const e0 = eq[i], e1 = eq[(i + 1) % 4];
          tri3(vt, e1, e0, colHi, mid, mid, autHi, midA, midA);
          tri3(vb, e0, e1, colLo, mid, mid, autLo, midA, midA);
        }
      }
      function rockTemplate() {
        const gb = GB();
        gbBlobOct(gb, 0, 0.5, 0, 1.5, 0.9, 1.2, shade(hexRGB(PAL.cliff[0]), 0.85), hexRGB(PAL.rock[1]), [0, 0, 0], [0, 0, 0], 0.3);
        return gbToGeometry(gb);
      }
      function buildFloraMeshes() {
        const decGeo = treeTemplateDec(), pineGeo = treeTemplatePine(), rockGeo = rockTemplate();
        const rng = W.rng.det;
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(), v3 = new THREE.Vector3(), col = new THREE.Color();
        const chunkW = W_SIZE / CHUNKS;
        function chunkIndex(x, z) {
          const cx = clamp(((x + W_SIZE / 2) / chunkW) | 0, 0, CHUNKS - 1);
          const cz = clamp(((z + W_SIZE / 2) / chunkW) | 0, 0, CHUNKS - 1);
          return cz * CHUNKS + cx;
        }
        W.chunks = [];
        W.treeIndex = [];
        [[W.flora.dec, decGeo], [W.flora.pine, pineGeo]].forEach(([list, geo]) => {
          const per = [];
          for (let i = 0; i < CHUNKS * CHUNKS; i++) per.push([]);
          list.forEach(e => per[chunkIndex(e.x, e.z)].push(e));
          per.forEach((arr, ci) => {
            if (!arr.length) return;
            const mesh = new THREE.InstancedMesh(geo, MAT.world, arr.length);
            arr.forEach((e, i) => {
              eu.set(0, e.ry, 0); q.setFromEuler(eu);
              const sy = e.s * rr(rng, 0.9, 1.15);
              const sc0 = e.dormant ? 0.001 : 1;
              v3.set(e.s * sc0, sy * sc0, e.s * sc0);
              m4.compose(new THREE.Vector3(e.x, e.y, e.z), q, v3);
              mesh.setMatrixAt(i, m4);
              col.setRGB(rr(rng, 0.88, 1.1), rr(rng, 0.9, 1.08), rr(rng, 0.88, 1.06));
              mesh.setColorAt(i, col);
              W.treeIndex.push({ mesh, i, x: e.x, z: e.z, y: e.y, s: e.s, sy, ry: e.ry, gone: !!e.dormant });
            });
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
            mesh.castShadow = true;
            mesh.frustumCulled = false;
            const ccx = -W_SIZE / 2 + (ci % CHUNKS + 0.5) * chunkW;
            const ccz = -W_SIZE / 2 + (((ci / CHUNKS) | 0) + 0.5) * chunkW;
            mesh.userData.sphere = new THREE.Sphere(new THREE.Vector3(ccx, hAt(ccx, ccz), ccz), chunkW * 0.75 + 300);
            scene.add(mesh);
            W.chunks.push(mesh);
          });
        });
        if (W.flora.rocks.length) {
          const mesh = new THREE.InstancedMesh(rockGeo, MAT.world, W.flora.rocks.length);
          W.flora.rocks.forEach((e, i) => {
            eu.set(0, e.ry, 0); q.setFromEuler(eu);
            v3.set(e.s, e.s * rr(rng, 0.6, 1.2), e.s * rr(rng, 0.75, 1.1));
            m4.compose(new THREE.Vector3(e.x, e.y, e.z), q, v3);
            mesh.setMatrixAt(i, m4);
            // every InstancedMesh sharing MAT.world MUST carry instanceColor: the
            // compiled program is shared, and a colorless mesh bound to a program
            // that expects instanceColor crashes the renderer (seed-dependent on
            // draw order). Rocks get a subtle grey jitter.
            const g = rr(rng, 0.85, 1.1);
            col.setRGB(g, g, g * rr(rng, 0.96, 1.04));
            mesh.setColorAt(i, col);
          });
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          mesh.castShadow = true; mesh.frustumCulled = false;
          scene.add(mesh);
        }
      }
      function buildMills() {
        const gb = GB();
        const dark = hexRGB(PAL.timber);
        for (let k = 0; k < 10; k++) {
          const a = k / 10 * Math.PI * 2;
          const sn = Math.sin(a), ca = Math.cos(a);
          const ri2 = 1.55, ro = 2.15;
          gbQuad(gb, [-0.85, sn * ri2, ca * ri2], [0.85, sn * ri2, ca * ri2], [0.85, sn * ro, ca * ro], [-0.85, sn * ro, ca * ro], shade(dark, 0.85 + 0.15 * Math.abs(sn)));
          gbQuad(gb, [-0.85, sn * ro, ca * ro], [0.85, sn * ro, ca * ro], [0.85, sn * ri2, ca * ri2], [-0.85, sn * ri2, ca * ri2], shade(dark, 0.7));
        }
        gbBox(gb, 0, -0.5, 0, 1.9, 1.0, 1.0, shade(dark, 1.2));
        const wheelGeo = gbToGeometry(gb);
        W.wheelMeshes = [];
        W.mills.forEach(m => {
          const mesh = new THREE.Mesh(wheelGeo, MAT.world);
          mesh.position.set(m.wx, (m.wy || SEA_Y) + 1.15, m.wz);
          mesh.rotation.order = 'YXZ';
          mesh.rotation.y = m.ry;
          mesh.castShadow = true;
          scene.add(mesh);
          W.wheelMeshes.push(mesh);
        });
      }

      // ---------- labels ----------
      function addLabelRaw(x, z, cls, html, yOff, onclick) {
        const el = document.createElement('div');
        el.className = 'lbl ' + cls;
        el.innerHTML = html;
        if (onclick) { el.addEventListener('click', onclick); }
        document.getElementById('labels').appendChild(el);
        W.labels.push({ el, x, z, yOff, cls });
      }
      function addLabel(s) {
        let cls = 'vil';
        let html = s.name;
        if (s.nameHistory && s.nameHistory.length > 1) {
          const histStr = s.nameHistory.map(h => h.name).join(' ➝ ');
          html = `<span title="Xưa gọi là: ${histStr}">${s.name}</span>`;
        }
        let yOff = 26;
        if (s.kind === 'capital') { cls = 'cap'; html = '<span class="crown">♛</span>' + html; yOff = 40; }
        else if (s.kind === 'town') { cls = 'town'; }
        else if (s.kind === 'ruin') { cls = 'ruin'; }
        else if (s.kind === 'outpost') { cls = 'outpost'; }
        else if (s.kind === 'hamlet') { cls = 'hamlet'; }
        if (html) addLabelRaw(s.x, s.z, cls, html, yOff, () => flyTo(s.x, s.z, (s.kind === 'capital' || s.kind === 'town') ? 820 : 420));
      }
      function buildLabels() {
        document.getElementById('labels').innerHTML = '';
        W.labels = [];
        W.settlements.forEach(addLabel);
        if (W.riverName && W.rivers.length) {
          const rp = W.rivers[0].pts;
          const mid = rp[(rp.length / 2) | 0];
          if (mid) addLabelRaw(mid.x, mid.z, 'geo', W.riverName, 8, null);
        }
        if (W.peak) addLabelRaw(W.peak.x, W.peak.z, 'geo', W.peak.name, 40, null);
      }
      const _lv = new THREE.Vector3(), _lv2 = new THREE.Vector3(), _fwd = new THREE.Vector3();
      let labelsOn = true;
      function updateLabels() {
        camera.getWorldDirection(_fwd);
        const R = CAM.radius;
        for (const l of W.labels) {
          let op = 0;
          if (labelsOn && !uiHidden) {
            if (l.cls === 'cap') op = R > 150 ? 1 : 0;
            else if (l.cls === 'town') op = R > 260 ? 1 : 0;
            else if (l.cls === 'vil' || l.cls === 'hamlet') op = (R > 300 && R < 3400) ? 1 : 0;
            else if (l.cls === 'ruin' || l.cls === 'outpost') op = (R > 300 && R < 2000) ? 1 : 0;
            else op = R > 900 ? 1 : 0;
          }
          if (op > 0) {
            _lv.set(l.x, hAt(l.x, l.z) + l.yOff, l.z);
            _lv2.subVectors(_lv, camera.position);
            const dist = _lv2.length();
            if (_lv2.dot(_fwd) < 0) op = 0;
            else {
              if (dist > 5600) op *= clamp01(1 - (dist - 5600) / 1200);
              _lv.project(camera);
              if (_lv.x < -1.05 || _lv.x > 1.05 || _lv.y < -1.05 || _lv.y > 1.05) op = 0;
              else {
                l.el.style.left = ((_lv.x + 1) / 2 * innerWidth) + 'px';
                l.el.style.top = ((1 - _lv.y) / 2 * innerHeight) + 'px';
              }
            }
          }
          l.el.style.opacity = op;
          l.el.style.pointerEvents = op > 0.1 ? 'auto' : 'none';
        }
      }

      /* =======================================================================
         SIMULATION — Phase 2: The Wheel
         ======================================================================= */
      const GOODS = ['grain', 'fish', 'timber', 'ore', 'tools', 'cloth', 'wine'];
      const G_NAME = { grain: 'grain', fish: 'salt fish', timber: 'timber', ore: 'ore', tools: 'good tools', cloth: 'cloth', wine: 'wine' };
      const G_BASE = { grain: 1, fish: 1.2, timber: 1.5, ore: 2.2, tools: 4.5, cloth: 4.0, wine: 5.0 };
      const AGENT_GEO = {};

      function needRate(s, g) {
        switch (g) {
          case 'grain': return s.pop;
          case 'fish': return s.pop * 0.4;
          case 'timber': return s.pop * 0.012;
          case 'ore': return s.kind === 'village' ? 0.5 : s.pop * 0.012;
          case 'tools': return s.pop * 0.01;
          case 'cloth': return s.pop * 0.008;
          default: return s.pop * 0.006;
        }
      }
      function priceOf(s, g) {
        const days = s.stores[g] / (needRate(s, g) + 1e-6);
        return G_BASE[g] * clamp(35 / (days + 3), 0.3, 4);
      }
      function daysOfFood(s) { return (s.stores.grain + s.stores.fish) / (s.pop + 1e-6); }

      // ---------- chronicler ----------
      const TRAIT_PRIORITY = ['cruel', 'pious', 'cynical', 'gentle', 'bold', 'craven'];
      const FLAVOR_APPEND = {
        pious: [" Cầu mong Thượng đế xót thương.", " Nhờ ơn bề trên.", " Thật là ý muốn của Thần linh."],
        cynical: [" Nhưng lòng tham con người thì vô đáy.", " Kẻ thắng được làm vua.", " Lại một trò hề của thế thái nhân tình."],
        cruel: [" Máu nhuộm đỏ cả một vùng.", " Chẳng còn gì ngoài những tiếng la hét.", " Bị giẫm đạp không thương tiếc."],
        gentle: [" Nước mắt tuôn rơi trên những cánh đồng.", " Sinh linh lầm than khôn xiết.", " Ôi, thật là một bi kịch xót xa."],
        bold: [" Những chiến công sẽ vang dội ngàn đời.", " Kẻ hèn nhát không có chỗ đứng.", " Mũi gươm không chùn bước trước kẻ thù."],
        craven: [" Thật là một điềm gở.", " Bầu trời u ám báo hiệu cái chết.", " Tương lai tăm tối chờ đợi tất cả."]
      };

      function updateChroniclerUI() {
        const ci = document.getElementById('chroniclerInfo');
        if (!ci) return;
        if (!W.chroniclerId || W.chroniclerId === -1) {
          ci.style.display = 'none';
        } else {
          const c = notable(W.chroniclerId);
          if (c) {
            ci.style.display = 'block';
            ci.innerHTML = `Được chép bởi: <b>${c.given}</b> (Tính cách: ${c.traits.join(', ')})`;
          }
        }
      }

      function assignChronicler() {
        const R = W.rng.hist;
        const candidates = W.notables.filter(n => n.alive && n.role !== 'monarch' && n.id !== W.chroniclerId);
        let c = null;
        if (candidates.length > 0) {
          c = pick(R, candidates);
        }
        if (!c) {
          if (W.realmPop <= 0) {
            W.chroniclerId = -1;
            chron('flavor', 'Không còn một ai sống sót để ghi chép. Những trang giấy này bị bỏ trắng trong tĩnh lặng nhiều năm ròng...', null, null, 10);
            updateChroniclerUI();
            return;
          } else {
            c = makeNotable({ rng: R });
          }
        }
        c.role = 'chronicler';
        W.chroniclerId = c.id;

        updateChroniclerUI();
        if (W.clock.day > 5) {
          chron('flavor', `Một Sử quan hoàng gia mới đã được bổ nhiệm: ${nName(c)}.`);
        }
      }

      function filterChronText(text, cls, pri, day) {
        if (!W.chroniclerId || W.chroniclerId === -1 || pri < 6 || cls === 'year' || cls === 'flavor') return text;
        const c = notable(W.chroniclerId);
        if (!c || !c.alive) return text;

        let dom = null;
        for (const t of TRAIT_PRIORITY) {
          if (c.traits.includes(t)) { dom = t; break; }
        }
        if (!dom) return text;

        const pool = FLAVOR_APPEND[dom];
        if (pool && pool.length > 0) {
          const idx = (Math.floor(day) + text.length) % pool.length;
          return text + pool[idx];
        }
        return text;
      }

      // ---------- chronicle ----------
      function dateStr(day) {
        const y = Math.floor(day / 360) + 1, ds = Math.floor((day % 360) / 90), dn = Math.floor(day % 90) + 1;
        return ord(dn) + ' of ' + SEASONS[ds] + ', Year ' + y;
      }
      function chron(cls, text, x, z, pri) {
        // during catch-up ticking the clock is already ahead; stamp with the day being simulated
        const day = Math.min(Math.floor(W.clock.day), W.dayTicked !== undefined ? W.dayTicked : Math.floor(W.clock.day));
        if (pri === undefined) pri = ({ reign: 9, war: 8, myth: 9, fate: 6 })[cls] || 0;

        let outText = filterChronText(text, cls, pri, day);
        // piously override specific words if applicable
        if (W.chroniclerId) {
          const c = notable(W.chroniclerId);
          if (c && c.alive && c.traits.includes('pious')) {
            outText = outText.replace(/quân địch/g, 'bọn vô đạo').replace(/kẻ địch/g, 'kẻ ngoại đạo');
          }
        }

        const e = { day, cls, text: outText, x, z, pri };
        W.chron.push(e);
        if (pri > 0 && x !== undefined && x !== null && W.beats) {
          W.beats.push(e);
          if (W.beats.length > 60) W.beats.splice(0, W.beats.length - 60);
        }
        W.lastChronDay = day;
        const sc = document.getElementById('chronScroll');
        const pinned = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 60;
        const el = document.createElement('div');
        el.className = 'ce ' + cls;
        el.innerHTML = (cls === 'year' ? '' : '<span class="d">' + dateStr(day) + '</span>') + text;
        if (x !== undefined && x !== null) {
          el.addEventListener('click', () => flyTo(x, z, 520));
        }
        sc.appendChild(el);
        while (sc.children.length > 150) sc.removeChild(sc.firstChild);
        if (pinned) sc.scrollTop = sc.scrollHeight;
        if (window.__annalsReady) {
          if (pri >= 8) playAlarm();
          else if (pri >= 6 && (cls === 'fate' || cls === 'war')) playDrone();
          else if (pri >= 4 && (cls === 'realm' || cls === 'crown')) playChime();
        }
      }
      const T = {
        opening() { return 'Nơi đây bắt đầu Biên Niên Sử của ' + W.realmName + '. Vương quốc có ' + fmt(Math.round(W.realmPop)) + ' thần dân sinh sống trong ' + W.settlements.length + ' vùng lãnh thổ, và hoàng gia nắm giữ ' + fmt(Math.round(W.treasury)) + ' đồng vàng.'; },
        year(y) { return 'Bắt đầu Năm ' + y + '.'; },
        winter(R) {
          return pick(R, [
            'Mùa đông phong tỏa các con đèo; kho lúa được kiểm tra và thấy ' + (pick(R, ['đủ ăn', 'ít hơn mong đợi', 'đầy ắp ngũ cốc'])) + '.',
            'Những bông tuyết đầu mùa rơi, và các ngả đường trở nên tĩnh lặng.']);
        },
        harvest(q) {
          if (q > 1.25) return 'Một vụ mùa bội thu chưa từng thấy; các kho chứa lúa của ' + W.realmName + ' chật ních ngũ cốc.';
          if (q > 1.05) return 'Vương quốc đón nhận một vụ mùa tốt tươi, tiếng hát vang vọng trên những chuyến xe bò.';
          if (q > 0.85) return 'Vụ mùa năm nay khá bình thường — không dư dả cũng chẳng thiếu thốn — và các bá quan đã ghi sổ xong.';
          if (q > 0.7) return 'Một vụ mùa ảm đạm; những thợ xay nghiền gạo trong im lặng.';
          return 'Mất mùa trầm trọng trên các cánh đồng; con người nhìn về kho dự trữ và cầu nguyện cho một mùa đông ấm áp.';
        },
        hungerStart(s) { return 'Cái đói rình rập trên các nẻo đường của ' + s.name + '; bánh mì đắt đỏ và lòng người dễ nổi nóng.'; },
        hungerEnd(s) { return 'Sự thiếu thốn ở ' + s.name + ' đã qua đi; bánh mì trở lại với giá cả phải chăng.'; },
        hungerDead(s, n) { return n + ' linh hồn đã được đưa ra khỏi ' + s.name + ' mùa này, chết vì cái đói tàn nhẫn.'; },
        famineDeep(s, n) { return 'Nạn đói ở ' + s.name + ' thêm trầm trọng; ' + (n > 0 ? n + ' người chết vì đói và ' : 'hiện vẫn') + ' chưa có đoàn cứu trợ nào trên đường.'; },
        grainRelief(src, dst) { return 'Một đoàn xe chở lúa mạch từ ' + src.name + ' đã mang đến sự cứu trợ cho vùng đất đang đói khát ' + dst.name + '.'; },
        firstRoute(a, b, g) { return 'Thương nhân giờ đây đã mở tuyến đường từ ' + a.name + ' đến ' + b.name + ', mang theo đầy ắp ' + G_NAME[g] + '.'; },
        firstSea(a, b, g) { return 'Một chiếc thuyền buồm rời bến từ ' + a.name + ' đi ' + b.name + ', khoang chứa đầy ' + G_NAME[g] + ' — vương quốc bắt đầu vươn ra biển lớn.'; },
        richCaravan(a, b, g, v) {
          return pick(W.rng.hist, [
            'Một đoàn lữ hành chở đầy ' + G_NAME[g] + ' đã đến ' + b.name + ' từ ' + a.name + '; vương quốc thu thuế được ' + fmt(Math.round(Math.min(v * W.rates.tax, 40))) + ' đồng vàng.',
            'Tiếng chuông la trên con đường ' + b.name + ': ' + G_NAME[g] + ' chuyển ra từ ' + a.name + ', và những người thu thuế mỉm cười đắc ý.',
            'Các phu xe từ ' + a.name + ' mang ' + G_NAME[g] + ' tới ' + b.name + ' và đã uống cạn lợi nhuận của mình khi màn đêm buông xuống.',
            'Chở trĩu nặng ' + G_NAME[g] + ', một đoàn xe từ ' + a.name + ' kẽo kẹt tiến vào ' + b.name + ' lúc chạng vạng.']);
        },
        founding(s, src) {
          return pick(W.rng.hist, [
            'Những người khai hoang từ ' + src.name + ' đã dựng lên những mái nhà đầu tiên ở ' + s.name + '; hoàng gia ban phước lành và hỗ trợ 150 đồng vàng.',
            'Một ngôi làng mới được khởi lập tại ' + s.name + ', cách ' + src.name + ' một ngày đường chông gai. Cầu mong đất mẹ hiền hòa.']);
        },
        clearing(s) {
          return pick(W.rng.hist, [
            'Tiếng rìu vang vọng quanh ' + s.name + '; khu rừng nhường chỗ cho những lưỡi cày và bãi chăn thả.',
            'Khói than củi và những cây sồi bị đốn hạ tại ' + s.name + ' — ngôi làng bắt đầu ăn sâu vào cánh rừng.']);
        },
        abandon(s) {
          return pick(W.rng.hist, [
            'Những mái nhà bị bỏ hoang ở rìa ngoài của ' + s.name + '; mái lá mục nát và cỏ dại mọc đầy trên những con hẻm.',
            s.name + ' ngày càng thu hẹp; những khoảng sân ngoài cùng đã được trả lại cho bầy quạ.']);
        },
        roadRecap(a, b, n) { return 'Thư ký hoàng gia ghi nhận tuyến đường giữa ' + a.name + ' và ' + b.name + ' bận rộn nhất trong năm nay: ' + n + ' chuyến hàng đã đi qua.'; },
        inn(s) { return 'Nơi những đoàn xe dừng chân nghỉ ngơi, một quán trọ đã mọc lên cùng với cái tên — người ta gọi nó là ' + s.name + '.'; },
        growth(s) {
          return pick(W.rng.hist, [
            'Những mái ngói mới đua nhau mọc lên dọc các con đường của ' + s.name + '; thợ xây và thợ lợp mái đang làm việc hết công suất.',
            s.name + ' đang phát triển; mùi gỗ mới xẻ lan tỏa khắp những khu đất.']);
        },
        migration(a, b) { return b ? 'Một đoàn người di cư đã rời khỏi ' + a.name + ' đến sính sống tại ' + b.name + ', mong tìm kiếm những bữa ăn no đủ hơn.' : 'Nạn đói và sự tuyệt vọng đã khiến cư dân ' + a.name + ' phải khăn gói rời bỏ quê hương, lang thang tìm vùng đất mới.'; },
        outpost(s) { return 'Một nhóm người tị nạn đã dựng lều trại dọc đường để bắt đầu cuộc sống mới.'; },
        hamlet(s) { return 'Khu lều trại giờ đã đông đúc và tự gọi mình là ' + s.name + ', những căn nhà gỗ bắt đầu mọc lên.'; },
        town(s) { return s.name + ' đã phát triển sầm uất và chính thức trở thành một thị trấn.'; },
        ruin(s) { return s.name + ' giờ đây chỉ còn là tàn tích. Những ngôi nhà hoang tàn trở thành nơi trú ngụ cho thú hoang.'; },
        prosper(s) { return s.name + ' đang trở nên thịnh vượng; khu chợ tấp nập từ tảng sáng cho tới lúc hoàng hôn.'; },
        treasury(n) { return 'Kho bạc của vương quốc đã vượt mốc ' + fmt(n) + ' đồng vàng; các thư ký phải mua thêm mực mới để ghi sổ.'; },
        flavor(R) {
          return pick(R, [
            'Tiếng sói tru vang lên từ rìa rừng, khiến bầy cừu và những gã mục đồng mất ngủ.',
            'Những cơn mưa kéo dài trên các cánh đồng, và vài người cho rằng đó là điềm báo vô hại.',
            'Một gã lái buôn rảo bước rao bán những dải ruy băng và những lời nói dối, và hắn kiếm bộn tiền từ cả hai thứ.',
            'Một lão già ở thủ đô thề rằng dòng sông vừa gọi tên lão. Lão đang bị đem ra bàn tán xôn xao.',
            'Đường sá khô ráo và đám phu xe đã có những chuyến đi cực nhanh trong tháng này.']);
        }
      };
      function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

      // ---------- Audio System ----------
      let ACTX = null;
      function initAudio() {
        if (ACTX) return;
        try { ACTX = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { }
      }
      function playSynth(type, freq, dur, vol, isLowDrone) {
        if (!ACTX) initAudio();
        if (!ACTX) return;
        if (ACTX.state === 'suspended') ACTX.resume();
        const osc = ACTX.createOscillator(), gain = ACTX.createGain();
        osc.type = type; osc.frequency.setValueAtTime(freq, ACTX.currentTime);
        if (isLowDrone) {
          const lfo = ACTX.createOscillator(), lfoGain = ACTX.createGain();
          lfo.type = 'sine'; lfo.frequency.value = 2; lfoGain.gain.value = 10;
          lfo.connect(lfoGain); lfoGain.connect(osc.frequency);
          lfo.start(); lfo.stop(ACTX.currentTime + dur);
        }
        gain.gain.setValueAtTime(0, ACTX.currentTime);
        gain.gain.linearRampToValueAtTime(vol, ACTX.currentTime + dur * 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, ACTX.currentTime + dur);
        osc.connect(gain); gain.connect(ACTX.destination);
        osc.start(); osc.stop(ACTX.currentTime + dur);
      }
      function playChime() { playSynth('sine', 440 + Math.random() * 220, 2.5, 0.15); }
      function playAlarm() { playSynth('square', 180, 1.5, 0.12); playSynth('square', 185, 1.5, 0.12); }
      function playDrone() { playSynth('triangle', 55, 6.0, 0.25, true); }

      // ---------- emergent narrative ----------
      function logEvent(type, actors, houses, settlements, cause) {
        if (!W.eventLog) return;
        const day = Math.min(Math.floor(W.clock.day), W.dayTicked !== undefined ? W.dayTicked : Math.floor(W.clock.day));
        const e = { day, type, actors: actors || [], houses: houses || [], settlements: settlements || [], cause: cause || '' };
        const i = W.eventLog.length;
        W.eventLog.push(e);
        e.actors.forEach(a => {
          if (!W.eventIdx.byActor.has(a)) W.eventIdx.byActor.set(a, []);
          W.eventIdx.byActor.get(a).push(i);
        });
        e.houses.forEach(h => {
          if (!W.eventIdx.byHouse.has(h)) W.eventIdx.byHouse.set(h, []);
          W.eventIdx.byHouse.get(h).push(i);
        });
        e.settlements.forEach(s => {
          if (!W.eventIdx.bySettlement.has(s)) W.eventIdx.bySettlement.set(s, []);
          W.eventIdx.bySettlement.get(s).push(i);
        });
        if (!W.eventIdx.byType.has(type)) W.eventIdx.byType.set(type, []);
        W.eventIdx.byType.get(type).push(i);

        if (W.eventLog.length > 3000) {
          // GC could go here in future, for now let it grow since 3000 is small
        }
      }

      const NarrativeEngine = {
        scan(day) {
          if (!W.narrative || day - W.narrative.lastScan < 30) return;
          W.narrative.lastScan = day;
          this.checkVengeance();
          this.checkRiseAndFall();
          this.checkRecurringDoom();
          this.checkStarCrossed();
          this.checkUnfinishedOath(day);
          this.checkOmens(day);
          if (day - W.narrative.lastNarrate > 90) this.narrate(day);
        },

        checkOmens(day) {
          if (!W.narrative.activeOmens) return;
          const keep = [];
          for (const omen of W.narrative.activeOmens) {
            let fulfilled = false;
            let targetEvent = null;
            if (omen.type === 'death') {
              const kills = W.eventIdx.byType.get('kill') || [];
              const actorEvs = W.eventIdx.byActor.get(omen.targetId) || [];
              const intersection = actorEvs.filter(i => kills.includes(i));
              targetEvent = intersection.map(i => W.eventLog[i]).find(e => e.day > omen.issueDay && e.actors[1] === omen.targetId);
              if (targetEvent) fulfilled = true;
            } else if (omen.type === 'plague') {
              const plagues = W.eventIdx.byType.get('plague') || [];
              const locEvs = W.eventIdx.bySettlement.get(omen.targetId) || [];
              const intersection = locEvs.filter(i => plagues.includes(i));
              targetEvent = intersection.map(i => W.eventLog[i]).find(e => e.day > omen.issueDay);
              if (targetEvent) fulfilled = true;
            } else if (omen.type === 'war' || omen.type === 'doom') {
              const wars = W.eventIdx.byType.get('war_start') || [];
              const houseEvs = W.eventIdx.byHouse.get(omen.targetId) || [];
              const intersection = houseEvs.filter(i => wars.includes(i));
              targetEvent = intersection.map(i => W.eventLog[i]).find(e => e.day > omen.issueDay);
              if (targetEvent) fulfilled = true;
            }

            if (fulfilled && targetEvent) {
              const key = `omen_fulfilled_${targetEvent.day}_${omen.type}_${omen.targetId}`;
              if (!W.narrative.completedArcs.find(a => a.key === key)) {
                W.narrative.completedArcs.push({
                  key, motif: 'fulfilled_prophecy',
                  startDay: omen.issueDay, endDay: targetEvent.day,
                  events: [targetEvent], actors: targetEvent.actors || [], houses: targetEvent.houses || [],
                  prophetId: omen.prophetId
                });
              }
            } else if (day > omen.expiryDay) {
              const prophet = notable(omen.prophetId);
              if (prophet && (prophet.role === 'chronicler' || prophet.id === W.chroniclerId || prophet.role === 'monarch' || prophet.age > 60) && chance(W.rng.hist, 0.3)) {
                chron('flavor', `Năm tháng trôi qua, lời tiên tri năm xưa của ${nName(prophet)} rốt cuộc chỉ là lời nói mớ.`, null, null, 1);
              }
            } else {
              keep.push(omen);
            }
          }
          W.narrative.activeOmens = keep;
        },

        checkVengeance() {
          const kills = (W.eventIdx.byType.get('kill') || []).map(i => W.eventLog[i]).filter(e => e.actors.length >= 2);
          kills.forEach(k1 => {
            const killer = k1.actors[0], victim = k1.actors[1];
            const victimKids = W.notables.filter(n => n.parent === victim).map(n => n.id);
            if (!victimKids.length) return;

            const vKills = kills.filter(k2 => k2.day > k1.day && k2.actors[1] === killer && victimKids.includes(k2.actors[0]));
            vKills.forEach(k2 => {
              const key = `vengeance_${killer}_${victim}_${k2.actors[0]}`;
              if (!W.narrative.completedArcs.find(a => a.key === key)) {
                W.narrative.completedArcs.push({
                  key, motif: 'vengeance',
                  startDay: k1.day, endDay: k2.day,
                  events: [k1, k2], actors: [killer, victim, k2.actors[0]],
                  houses: k1.houses.concat(k2.houses)
                });
              }
            });
          });
        },

        checkRiseAndFall() {
          // Rise and fall: notable becomes monarch then gets killed/exiled
          const crowns = (W.eventIdx.byType.get('crowned') || []).map(i => W.eventLog[i]);
          const kills = (W.eventIdx.byType.get('kill') || []).map(i => W.eventLog[i]);
          crowns.forEach(c => {
            const mon = c.actors[0];
            const downfall = kills.find(k => k.actors[1] === mon && k.day > c.day);
            if (downfall) {
              const key = `risefall_${mon}`;
              if (!W.narrative.completedArcs.find(a => a.key === key)) {
                W.narrative.completedArcs.push({
                  key, motif: 'rise_fall',
                  startDay: c.day, endDay: downfall.day,
                  events: [c, downfall], actors: downfall.actors, houses: downfall.houses
                });
              }
            }
          });
        },

        checkRecurringDoom() {
          const disasters = ['plague', 'fire', 'ruin', 'famine', 'dragon_attack'];
          disasters.forEach(dtype => {
            const evs = (W.eventIdx.byType.get(dtype) || []).map(i => W.eventLog[i]);
            for (let i = 0; i < evs.length; i++) {
              for (let j = i + 1; j < evs.length; j++) {
                const e1 = evs[i], e2 = evs[j];
                if (e2.day - e1.day > 720 && e1.settlements[0] && e1.settlements[0] === e2.settlements[0]) {
                  const key = `doom_${dtype}_${e1.settlements[0]}`;
                  if (!W.narrative.completedArcs.find(a => a.key === key)) {
                    W.narrative.completedArcs.push({
                      key, motif: 'recurring_doom',
                      startDay: e1.day, endDay: e2.day,
                      events: [e1, e2], actors: [], settlements: [e1.settlements[0]]
                    });
                  }
                }
              }
            }
          });
        },

        checkStarCrossed() {
          const marriages = (W.eventIdx.byType.get('marriage') || []).map(i => W.eventLog[i]);
          marriages.forEach(m => {
            if (m.houses.length === 2 && W.houses[m.houses[0]] && W.houses[m.houses[1]]) {
              const grudge = W.houses[m.houses[0]].grudges[m.houses[1]] || 0;
              if (grudge > 0) {
                const key = `starcrossed_${m.actors[0]}_${m.actors[1]}`;
                if (!W.narrative.completedArcs.find(a => a.key === key)) {
                  W.narrative.completedArcs.push({
                    key, motif: 'star_crossed', startDay: m.day, endDay: m.day,
                    events: [m], actors: m.actors, houses: m.houses
                  });
                }
              }
            }
          });
        },

        checkUnfinishedOath(day) {
          // Abandoned vengeance: killer dies before victim's children can avenge
          const kills = (W.eventIdx.byType.get('kill') || []).map(i => W.eventLog[i]).filter(e => e.actors.length >= 2);
          kills.forEach(k1 => {
            const killer = k1.actors[0], victim = k1.actors[1];
            const victimKids = W.notables.filter(n => n.parent === victim);
            if (!victimKids.length) return;
            const killerDeath = kills.find(k => k.actors[1] === killer && k.day > k1.day);
            if (killerDeath && !victimKids.some(kid => kid.id === killerDeath.actors[0])) {
              const key = `unoath_${killer}_${victim}`;
              if (!W.narrative.completedArcs.find(a => a.key === key)) {
                W.narrative.completedArcs.push({
                  key, motif: 'unfinished_oath', startDay: k1.day, endDay: killerDeath.day,
                  events: [k1, killerDeath], actors: [killer, victim], houses: k1.houses
                });
              }
            }
          });
        },

        arcDramatic(arc) {
          const years = (arc.endDay - arc.startDay) / 360;
          const deaths = arc.events.filter(e => e.type === 'kill').length;
          const involvesRuler = arc.actors.some(id => { const n = notable(id); return n && (n.role === 'monarch' || n.wasMonarch); });
          const ruined = arc.events.some(e => e.type === 'ruin');
          const BASE = { vengeance: 3, rise_fall: 2, recurring_doom: 2.5, star_crossed: 2, unfinished_oath: 1.5, fulfilled_prophecy: 3 };
          return Math.max(0, Math.min(10, (BASE[arc.motif] || 2) + Math.min(years / 10, 3) + deaths * 1.5 + (involvesRuler ? 2 : 0) + (ruined ? 2 : 0)));
        },

        narrate(day) {
          if (!W.narrative.completedArcs.length) return;
          const cand = W.narrative.completedArcs.filter(a => !a.narrated);
          if (!cand.length) return;
          cand.sort((a, b) => this.arcDramatic(b) - this.arcDramatic(a));
          const arc = cand[0];
          arc.narrated = true;
          W.narrative.lastNarrate = day;

          let text = '';
          const nNameId = (id) => { const n = notable(id); return n ? nName(n) : 'ai đó'; };
          const hNameIdx = (idx) => houseName(idx);
          const yrs = Math.max(1, Math.round((arc.endDay - arc.startDay) / 360));
          const R = W.rng.hist;

          if (arc.motif === 'vengeance') {
            text = pick(R, [
              `Đây là hồi kết của mối thù ${yrs} năm. Khi ${nNameId(arc.actors[1])} gục ngã dưới tay ${nNameId(arc.actors[0])}, không ai ngờ rằng đứa trẻ ${nNameId(arc.actors[2])} sẽ lớn lên và đòi nợ máu này. Lưỡi gươm báo thù không bao giờ rỉ sét.`,
              `${nNameId(arc.actors[2])} đã trả được nợ máu cho cha mẹ mình sau ${yrs} năm ròng rã chờ đợi. Sinh mạng của ${nNameId(arc.actors[0])} chính là cái giá phải trả cho ân oán năm xưa.`
            ]);
          } else if (arc.motif === 'fulfilled_prophecy') {
            const tgtName = arc.events[0].type === 'plague' ? W.settlements[arc.events[0].settlements[0]].name :
              arc.events[0].type === 'war_start' ? 'Gia Tộc ' + houseName(arc.events[0].houses[0]) :
                nName(notable(arc.actors[1]));
            text = pick(R, [
              `Lời tiên tri đẫm máu năm xưa của ${nNameId(arc.prophetId)} cuối cùng đã ứng nghiệm sau ${yrs} năm. Số phận của ${tgtName} đã được định đoạt đúng như lời sấm truyền, không thể tránh khỏi.`,
              `Những lời cảnh báo của ${nNameId(arc.prophetId)} từng bị coi là điên rồ, cho đến ngày thảm họa ập xuống ${tgtName}. Một kết cục đã được báo trước từ ${yrs} năm qua.`
            ]);
          } else if (arc.motif === 'rise_fall') {
            text = pick(R, [
              `Một đời thăng trầm của ${nNameId(arc.actors[0])} đã khép lại. Từng vươn tới tột đỉnh quyền lực, để rồi cuối cùng bị nuốt chửng bởi chính tham vọng của mình.`,
              `Biên niên sử sẽ ghi nhớ ${nNameId(arc.actors[0])} — kẻ đã chạm tay vào vương miện, nhưng không thể giữ nổi sinh mạng sau ${yrs} năm vùng vẫy.`
            ]);
          } else if (arc.motif === 'recurring_doom') {
            const dis = arc.events[0].type === 'plague' ? 'bệnh dịch' : arc.events[0].type === 'fire' ? 'bà hỏa' : 'tai ương';
            const tgtName = W.settlements[arc.settlements[0]].name;
            text = pick(R, [
              `Lịch sử dường như lặp lại. Sau ${yrs} năm, ${dis} lại một lần nữa giáng xuống ${tgtName}, như một lời nguyền không thể phá giải.`,
              `Định mệnh thật trớ trêu. Những bóng ma của ${yrs} năm trước lại hiện về bủa vây ${tgtName} bằng ${dis} tàn khốc.`
            ]);
          } else if (arc.motif === 'star_crossed') {
            text = pick(R, [
              `Bất chấp mối thù sâu đậm giữa hai gia tộc, ${nNameId(arc.actors[0])} và ${nNameId(arc.actors[1])} đã thề non hẹn biển. Một nụ hoa mọc lên giữa bãi chiến trường.`,
              `Tình yêu và thù hận đan xen. Cuộc hôn nhân của ${nNameId(arc.actors[0])} và ${nNameId(arc.actors[1])} có thể là nhịp cầu hòa bình, hoặc sẽ là mồi lửa cho cuộc chiến thảm khốc hơn.`
            ]);
          } else if (arc.motif === 'unfinished_oath') {
            text = pick(R, [
              `Cái chết của ${nNameId(arc.actors[0])} đã mang theo mối hận thù vĩnh viễn xuống mồ. Dòng máu của ${nNameId(arc.actors[1])} sẽ không bao giờ có cơ hội tự tay báo thù.`,
              `Lời thề máu đã thành dĩ vãng. Kẻ sát nhân ${nNameId(arc.actors[0])} đã chết trước khi con cái của ${nNameId(arc.actors[1])} kịp giương gươm đòi mạng.`
            ]);
          }

          let x, z;
          if (arc.settlements && arc.settlements.length) {
            const s = W.settlements[arc.settlements[0]];
            if (s) {
              x = s.x; z = s.z;
              s.nameLockedUntil = day + 36000; // Khóa đột biến tên 100 năm sau khi lên Saga
            }
          } else {
            x = W.settlements[0].x; z = W.settlements[0].z;
          }

          chron('saga', `<span class="saga-title">⚜ Biên Niên Sử phát hiện một Saga ⚜</span><span class="saga-body">${text}</span>`, x, z, 10);
          arc.mythText = W.chron[W.chron.length - 1].text;
        }
      };

      // ---------- economy init ----------
      function initEconomy() {
        W.rng.hist = makeStream(W.seed + ':hist');
        W.rng.lang = makeStream(W.seed + ':lang');
        W.rng.whisper = makeStream(W.seed + ':whisper');
        W.treasury = 800;
        W.mana = 100;
        W.dayTicked = Math.floor(W.clock.day);
        W.playerActions = [];
        W.agents = [];
        W.rebuildQueue = new Set();
        W.routeSeen = new Set();
        W.seaSeen = false;
        W.chron = [];
        W.eventLog = [];
        W.eventIdx = { byActor: new Map(), byHouse: new Map(), bySettlement: new Map(), byType: new Map() };
        W.narrative = { pendingArcs: [], completedArcs: [], abandonedArcs: [], activeOmens: [], lastScan: 0, lastNarrate: 0 };
        W.lastChronDay = Math.floor(W.clock.day);
        W.lastTradeChron = 0;
        W.nextTreasMile = 5000;
        document.getElementById('chronScroll').innerHTML = '';
        readRates();
        W.tradeStats = { spawned: 0, arrived: 0, out: {}, tolls: 0 };
        W.pairLoads = new Map();
        W.armies = [];
        W.cairns = [];
        W.fx = [];
        W.beats = [];
        W.banditCamps = [];
        W.banditKing = null;
        W.landmarks = [];
        W.progress = null;
        W.series = [];
        W.routeVolume = new Map();
        W.weather = { state: 'clear', until: 0, wind: 0 };
        W.snowpack = 0; W.floodMeter = 0; W.floodF = 0; W.lastFlood = -9999;
        W.drought = null; W.blessNext = false;
        W.eclipseUntil = 0; W.redMoonUntil = -1; W.comet = null; W.cometYear = -1; W.prophet = null;
        const mb = document.querySelector('.mythrow button.on');
        W.rates.myth = mb ? +mb.dataset.myth : 1;
        ['plagueV', 'plagueL', 'disaster', 'bandit', 'aggression', 'fertility'].forEach(k => {
          if (W.rates[k] === undefined) W.rates[k] = 1;
        });
        const dR = W.rng.hist;
        W.dragon = {
          name: pick(dR, ['Vharagor', 'Cindermaw', 'Aszhurax', 'Old Ember', 'Gorthrax', 'Umbryss']),
          state: 'sleeping', sleepUntil: 900, hoard: 2500, dead: false,
          lair: { x: W.peak.x, z: W.peak.z }, mesh: null, target: null, phaseStart: 0, phaseDur: 1
        };
        let realmPop = 0;
        W.settlements.forEach(s => { initSettlementEconomy(s); realmPop += s.pop; });
        W.realmPop = realmPop;
        buildTradeRoutes();
      }
      function initSettlementEconomy(s) {
        let farm = 0, forest = 0, rock = 0, tot = 0;
        const rad = s.kind === 'capital' ? 650 : s.kind === 'town' ? 480 : 330;
        for (let k = 0; k < 160; k++) {
          const a = k / 160 * Math.PI * 2, r2 = rad * Math.sqrt((k % 16) / 16 + 0.04);
          const gi = idx(Math.round(worldToGrid(clamp(s.x + Math.cos(a) * r2, -2990, 2990))), Math.round(worldToGrid(clamp(s.z + Math.sin(a) * r2, -2990, 2990))));
          const b = W.B[gi]; tot++;
          if (b === 1) farm++; else if (b === 2 || b === 3) forest++; else if (b === 4) rock++;
        }
        s.geo = {
          farm: clamp(farm / tot * 2.8, s.kind === 'capital' ? 0.85 : 0.3, 1.5),
          forest: clamp(forest / tot * 2.2, 0.05, 1),
          ore: (rock / tot > 0.05 && s.kind !== 'village') ? 1 : 0,
          fish: s.harbor ? 1 : 0
        };
        s.stores = {
          grain: s.pop * 75, fish: s.pop * (s.harbor ? 8 : 2), timber: s.pop * 2, ore: 0,
          tools: s.pop * 0.5, cloth: s.pop * 0.3, wine: s.pop * 0.2
        };
        s.prosperity = 0.5; s.hunger = 0; s.unrest = 8;
        s.growthDebt = 0; s.migOut = 0; s.hungerDead = 0; s.tradeAct = 0;
        s.hungerFlag = false; s.prosperFlag = false; s.grownCount = 0;
        s.maxBuildings = s.buildings.length + (s.kind === 'capital' ? 500 : s.kind === 'town' ? 220 : 30);
        s.landPop = s.maxBuildings * 6.2;   // the land feeds only so many
        s.growR = s.R;                       // the built edge creeps outward with need
        s.clearedR = s.R * 1.12;             // woods already felled at founding
        s.decayDebt = 0; s.decayed = 0;
        s.ruins = []; s.inf = 0; s.sus = 1; s.plagueFlag = false; s.plagueDead = 0;
        s.fire = null; s.fireChron = false;
      }
      function buildTradeRoutes() {
        W.routes = new Map();
        const n = W.settlements.length;
        const adj = []; for (let i = 0; i < n; i++) adj.push([]);
        W.roads.forEach(rd => {
          const a = W.settlements.indexOf(rd.from), b = W.settlements.indexOf(rd.to);
          if (a < 0 || b < 0) return;
          let len = 0;
          for (let i = 1; i < rd.pts.length; i++) len += dist2d(rd.pts[i].x, rd.pts[i].z, rd.pts[i - 1].x, rd.pts[i - 1].z);
          adj[a].push({ to: b, pts: rd.pts, len }); adj[b].push({ to: a, pts: rd.pts, len, rev: true });
        });
        for (let i = 0; i < n; i++) {
          // dijkstra-lite from i
          const dist = new Array(n).fill(1e18), prev = new Array(n).fill(null), done = new Array(n).fill(false);
          dist[i] = 0;
          for (let k = 0; k < n; k++) {
            let u = -1, ud = 1e18;
            for (let v = 0; v < n; v++) if (!done[v] && dist[v] < ud) { ud = dist[v]; u = v; }
            if (u < 0) break;
            done[u] = true;
            adj[u].forEach(e => { if (dist[u] + e.len < dist[e.to]) { dist[e.to] = dist[u] + e.len; prev[e.to] = { from: u, e }; } });
          }
          for (let j = 0; j < n; j++) {
            if (i === j || !prev[j]) continue;
            let pts = [];
            let cur = j;
            while (cur !== i) {
              const p = prev[cur];
              const seg = p.e.rev ? p.e.pts.slice().reverse() : p.e.pts.slice();
              pts = seg.concat(pts);
              cur = p.from;
            }
            const res = resample(pts, 30);
            const cum = [0];
            for (let k2 = 1; k2 < res.length; k2++) cum.push(cum[k2 - 1] + dist2d(res[k2].x, res[k2].z, res[k2 - 1].x, res[k2 - 1].z));
            W.routes.set(i + '>' + j, { pts: res, cum, dist: cum[cum.length - 1] });
          }
        }
        // sea routes between harbors
        W.seaRoutes = new Map();
        if (W.hasCoast) {
          const hs = W.settlements.map((s, i) => ({ s, i })).filter(o => o.s.harbor && o.s.pierEnd);
          for (const A of hs) for (const B of hs) {
            if (A.i === B.i) continue;
            const a = A.s.pierEnd, b = B.s.pierEnd;
            const ao = { x: a.x + Math.cos(A.s.pierOut) * 220, z: a.z + Math.sin(A.s.pierOut) * 220 };
            const bo = { x: b.x + Math.cos(B.s.pierOut) * 220, z: b.z + Math.sin(B.s.pierOut) * 220 };
            let mid = { x: (ao.x + bo.x) / 2, z: (ao.z + bo.z) / 2 };
            for (let t2 = 0; t2 < 14 && hAt(mid.x, mid.z) > -2; t2++) {
              mid.x += Math.cos((A.s.pierOut + B.s.pierOut) / 2) * 90;
              mid.z += Math.sin((A.s.pierOut + B.s.pierOut) / 2) * 90;
            }
            const res = resample(chaikin([a, ao, mid, bo, b]), 55);
            const cum = [0];
            for (let k2 = 1; k2 < res.length; k2++) cum.push(cum[k2 - 1] + dist2d(res[k2].x, res[k2].z, res[k2 - 1].x, res[k2 - 1].z));
            W.seaRoutes.set(A.i + '>' + B.i, { pts: res, cum, dist: cum[cum.length - 1] });
          }
        }
      }
      function readRates() {
        if (!W.rates) W.rates = { harvest: 1, birth: 1, mortality: 1, trade: 1, tax: 0.12 };
        document.querySelectorAll('#drawer input[type=range]').forEach(r => {
          const k = r.dataset.r;
          if (k === 'tax') W.rates.tax = (+r.value) / 100;
          else W.rates[k] = 0.25 * Math.pow(16, +r.value);
        });
      }

      // ---------- agents ----------
      function agentTemplates() {
        if (AGENT_GEO.caravan) return;
        const rng = makeStream('agents');
        const gbC = GB();
        const hide = jit(rng, hexRGB(0x7a6248), 0.05), dark = hexRGB(0x4a3b2a);
        for (const mz of [-4, 0, 4]) {
          gbBox(gbC, 0, 0.62, mz, 0.58, 0.55, 1.2, hide, shade(hide, 1.06));           // body
          gbBox(gbC, 0, 1.02, mz + 0.72, 0.26, 0.44, 0.32, shade(hide, 0.94));            // head
          for (const lx of [-0.18, 0.18]) for (const lz of [-0.42, 0.42])
            gbBox(gbC, lx, 0, mz + lz, 0.1, 0.64, 0.1, dark);
          const pc = jit(rng, hexRGB(pick(rng, PAL.canopyA)), 0.06);
          gbBox(gbC, 0, 1.16, mz, 0.66, 0.4, 0.78, pc, shade(pc, 1.1));                 // pack
        }
        gbBox(gbC, 0.55, 0, 5.4, 0.3, 1.0, 0.26, jit(rng, hexRGB(0x8a7355), 0.06));    // drover
        gbBox(gbC, 0.55, 1.0, 5.4, 0.24, 0.24, 0.24, hexRGB(0xc9a582));
        AGENT_GEO.caravan = gbToGeometry(gbC);
        AGENT_GEO.caravan.userData.keep = true;
        const gbS = GB();
        const hull = jit(rng, hexRGB(0x5c4530), 0.04), sail = hexRGB(0xe6ddc4);
        gbBox(gbS, 0, 0.1, 0, 2.0, 1.15, 5.6, hull, shade(hull, 1.15));
        gbBox(gbS, 0, 0.4, 3.1, 1.2, 0.85, 1.3, shade(hull, 0.95));
        gbBox(gbS, 0, 1.25, -2.2, 1.7, 0.95, 1.5, shade(hull, 1.02), shade(hull, 1.12));
        gbCylinder(gbS, 0, 1.2, 0.3, 0.13, 4.6, 5, shade(hull, 0.9));
        gbBox(gbS, 0, 5.4, 0.3, 3.3, 0.12, 0.12, shade(hull, 0.85));
        gbQuad(gbS, [-1.6, 2.6, 0.42], [1.6, 2.6, 0.42], [1.55, 5.35, 0.36], [-1.55, 5.35, 0.36], sail);
        gbQuad(gbS, [1.6, 2.6, 0.42], [-1.6, 2.6, 0.42], [-1.55, 5.35, 0.36], [1.55, 5.35, 0.36], shade(sail, 0.88));
        gbTri(gbS, 0, 5.9, 0.3, 0, 5.55, 0.3, 0.85, 5.72, 0.3, jit(rng, hexRGB(0x8c2f2f), 0.04));
        AGENT_GEO.cog = gbToGeometry(gbS);
        AGENT_GEO.cog.userData.keep = true;
      }
      function spawnAgent(kind, src, dst, good, qty, route, day) {
        agentTemplates();
        const mesh = new THREE.Mesh(AGENT_GEO[kind], MAT.world);
        mesh.castShadow = true;
        mesh.userData.agent = true;
        scene.add(mesh);
        const a = {
          kind, src, dst, good, qty, departDay: day, route,
          speed: kind === 'cog' ? 480 : 300, mesh, value: 0
        };   // m per sim-day: journeys take days, and can be watched
        W.agents.push(a);
        if (W.tradeStats) { W.tradeStats.spawned++; W.tradeStats.out[good] = (W.tradeStats.out[good] || 0) + qty; }
        return a;
      }
      function routePos(route, d) {
        const cum = route.cum, pts = route.pts;
        if (d <= 0) return { x: pts[0].x, z: pts[0].z, tx: 0, tz: 1 };
        if (d >= route.dist) {
          const p = pts[pts.length - 1], q = pts[pts.length - 2] || p;
          return { x: p.x, z: p.z, tx: p.x - q.x, tz: p.z - q.z };
        }
        let lo = 0, hi = cum.length - 1;
        while (lo < hi - 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
        const t = (d - cum[lo]) / Math.max(1e-6, cum[lo + 1] - cum[lo]);
        const p = pts[lo], q = pts[lo + 1];
        return { x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t, tx: q.x - p.x, tz: q.z - p.z };
      }
      function roadY(x, z) {
        // travellers ride the bridge deck, not the riverbed under it
        let y = hAt(x, z);
        if (W.bridges) for (const br of W.bridges) {
          const dx = br.b.x - br.a.x, dz = br.b.z - br.a.z;
          const L2 = dx * dx + dz * dz;
          if (!L2 || br.y === undefined) continue;
          const t = clamp(((x - br.a.x) * dx + (z - br.a.z) * dz) / L2, 0, 1);
          if (dist2d(x, z, br.a.x + dx * t, br.a.z + dz * t) < 7) y = Math.max(y, br.y);
        }
        return y;
      }
      function updateAgents() {
        const now = W.clock.day;
        for (const a of W.agents) {
          const d = clamp((now - a.departDay) * a.speed, 0, a.route.dist);
          const p = routePos(a.route, d);
          const y = a.kind === 'cog'
            ? SEA_Y + 0.05 + Math.sin(now * 38 + d * 0.01) * 0.12
            : roadY(p.x, p.z) + 0.12 + Math.sin(d * 0.9) * 0.05;
          a.mesh.position.set(p.x, y, p.z);
          a.mesh.rotation.y = Math.atan2(p.tx, p.tz);
          // stay legible from altitude: agents swell into map-markers as the camera rises
          const sc = clamp(CAM.radius / 300, 1, 6) * (a.kind === 'cog' ? 0.9 : 1);
          a.mesh.scale.setScalar(sc);
        }
      }
      function removeAgent(a) {
        scene.remove(a.mesh);
        const i = W.agents.indexOf(a);
        if (i >= 0) W.agents.splice(i, 1);
        if (CAM.follow === a) CAM.follow = null;
      }
      function spawnTraders(day) {
        const R = W.rng.hist;
        let nCar = 0, nCog = 0;
        W.agents.forEach(a => a.kind === 'caravan' ? nCar++ : nCog++);
        W.settlements.forEach((src, si) => {
          GOODS.forEach(g => {
            if (nCar >= 36) return;
            const isFood = g === 'grain' || g === 'fish';
            if (src.inf > 0.15 && !isFood) return;   // quarantine — but grain still moves, for mercy and for profit
            const daysS = src.stores[g] / (needRate(src, g) + 1e-6);
            if (daysS < (isFood ? 35 : 42)) return;
            let best = null;
            W.settlements.forEach((dst, di) => {
              if (dst === src) return;
              if (dst.inf > 0.15 && !isFood) return;
              const rt = W.routes.get(si + '>' + di);
              if (!rt) return;
              let m = priceOf(dst, g) - priceOf(src, g) - rt.dist * 0.0003;
              if (isFood) m += dst.hunger * 1.5;
              if (m > G_BASE[g] * 0.1 && (!best || m > best.m)) best = { dst, di, m, rt };
            });
            if (!best) return;
            if (!chance(R, clamp(0.4 * W.rates.trade, 0.02, 0.97))) return;
            // food moves in bulk trains; craft goods travel in small precious loads
            const qty = isFood
              ? Math.min(Math.round(src.stores[g] * 0.25), 900)
              : Math.min(Math.round(src.stores[g] * 0.22), 30);
            if (qty < (isFood ? 100 : 10)) return;
            src.stores[g] -= qty;
            spawnAgent('caravan', src, best.dst, g, qty, best.rt, day);
            nCar++;
          });
          // cogs
          if (src.harbor && nCog < 8) {
            GOODS.forEach(g => {
              if (nCog >= 8) return;
              const daysS = src.stores[g] / (needRate(src, g) + 1e-6);
              if (daysS < 55) return;
              let best = null;
              W.settlements.forEach((dst, di) => {
                if (dst === src || !dst.harbor) return;
                const rt = W.seaRoutes.get(si + '>' + di);
                if (!rt) return;
                const m = priceOf(dst, g) - priceOf(src, g) - rt.dist * 0.00012;
                if (m > G_BASE[g] * 0.1 && (!best || m > best.m)) best = { dst, di, m, rt };
              });
              if (!best) return;
              if (!chance(R, clamp(0.3 * W.rates.trade, 0.02, 0.9))) return;
              const isFood = g === 'grain' || g === 'fish';
              const qty = isFood
                ? Math.min(Math.round(src.stores[g] * 0.3), 3200)
                : Math.min(Math.round(src.stores[g] * 0.3), 90);
              if (qty < (isFood ? 250 : 25)) return;
              src.stores[g] -= qty;
              spawnAgent('cog', src, best.dst, g, qty, best.rt, day);
              nCog++;
            });
          }
        });
      }
      function processArrivals(day) {
        for (const a of W.agents.slice()) {
          if ((day - a.departDay) * a.speed < a.route.dist) continue;
          const { src, dst, good, qty } = a;
          dst.stores[good] += qty;
          const value = qty * priceOf(dst, good);
          W.treasury += Math.min(value * W.rates.tax, 40);   // road tolls, not confiscation
          dst.tradeAct += 1; src.tradeAct += 0.5;
          if (dst.historyTags) dst.historyTags.trade += 1;
          const si = W.settlements.indexOf(src), di = W.settlements.indexOf(dst);
          const pairKey = Math.min(si, di) + '~' + Math.max(si, di);
          if (W.tradeStats) { W.tradeStats.arrived++; W.tradeStats.tolls += Math.min(value * W.rates.tax, 40); }
          if (W.pairLoads) W.pairLoads.set(pairKey, (W.pairLoads.get(pairKey) || 0) + 1);
          if (W.routeVolume) W.routeVolume.set(si + '>' + di, (W.routeVolume.get(si + '>' + di) || 0) + 1);
          if (src.inf > 0.06 && chance(W.rng.hist, 0.13 * W.rates.plagueV)) infect(dst, day);
          if (a.kind === 'cog' && !W.seaSeen) {
            W.seaSeen = true;
            chron('realm', T.firstSea(src, dst, good), dst.x, dst.z);
          } else if (!W.routeSeen.has(pairKey)) {
            W.routeSeen.add(pairKey);
            chron('realm', T.firstRoute(src, dst, good), dst.x, dst.z);
          } else if (dst.hungerFlag && !dst.reliefFlag && (good === 'grain' || good === 'fish')) {
            dst.reliefFlag = true;
            chron('fate', T.grainRelief(src, dst), dst.x, dst.z);
          } else if (value > 420 && day - W.lastTradeChron > 25 && chance(W.rng.hist, 0.4)) {
            W.lastTradeChron = day;
            chron('realm', T.richCaravan(src, dst, good, value), dst.x, dst.z);
          }
          removeAgent(a);
        }
      }

      // ---------- growth, clearing, decay, founding ----------
      const _zeroM4 = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
      function clearTreesAround(s, r) {
        if (!W.treeIndex) return 0;
        let cleared = 0;
        const touched = new Set();
        for (const t of W.treeIndex) {
          if (t.gone) continue;
          if (dist2d(t.x, t.z, s.x, s.z) < r) {
            t.gone = true;
            _zeroM4.setPosition(t.x, -50, t.z);
            t.mesh.setMatrixAt(t.i, _zeroM4);
            touched.add(t.mesh);
            cleared++;
          }
        }
        touched.forEach(m => { m.instanceMatrix.needsUpdate = true; });
        if (cleared) s.clearedR = Math.max(s.clearedR, r);
        return cleared;
      }
      const _grow4 = new THREE.Matrix4(), _growQ = new THREE.Quaternion(), _growE = new THREE.Euler(), _growV = new THREE.Vector3();
      function reviveTree(t) {
        _growE.set(0, t.ry, 0); _growQ.setFromEuler(_growE);
        _growV.set(t.s, t.sy || t.s, t.s);
        _grow4.compose(new THREE.Vector3(t.x, t.y || hAt(t.x, t.z) - 0.25, t.z), _growQ, _growV);
        t.mesh.setMatrixAt(t.i, _grow4);
        t.mesh.instanceMatrix.needsUpdate = true;
        t.gone = false;
      }
      function forestCreep() {
        // each year a few felled or dormant trees return, where no plough forbids it
        const R = W.rng.hist;
        let want = ri(R, 5, 14), done = 0;
        for (let tries = 0; tries < 500 && done < want; tries++) {
          const t = pick(R, W.treeIndex);
          if (!t || !t.gone) continue;
          let blocked = false;
          for (const s of W.settlements) {
            if (dist2d(t.x, t.z, s.x, s.z) < (s.clearedR || s.R) * 1.05) { blocked = true; break; }
          }
          if (blocked) continue;
          reviveTree(t);
          done++;
        }
      }
      function removeBuildings(s, n) {
        // the outermost, humblest roofs empty first; civic buildings endure
        const cands = s.buildings
          .filter(b => b.t !== ARCH.KEEP && b.t !== ARCH.TEMPLE && b.t !== ARCH.MILL)
          .sort((a, b) => dist2d(b.x, b.z, s.x, s.z) - dist2d(a.x, a.z, s.x, s.z));
        let removed = 0;
        for (let i = 0; i < n && cands.length; i++) {
          const b = cands.shift();
          const at = s.buildings.indexOf(b);
          if (at >= 0) {
            s.buildings.splice(at, 1);
            if (!s.ruins) s.ruins = [];
            s.ruins.push({ x: b.x, z: b.z, ry: b.ry, day: W.clock.day });
            removed++;
          }
        }
        if (removed) W.rebuildQueue.add(s);
        return removed;
      }
      function foundVillage(day, near) {
        const act = !!(near && near.act);   // a deliberate charter: honor the chosen ground
        if (W.settlements.length >= 14) {
          if (act) chron('crown', 'Yêu cầu cấp hiến chương mới đã bị từ chối: vương quốc đã có đủ thị trấn, theo lời các viên thư ký phải vẽ bản đồ.', near.x, near.z, 3);
          return false;
        }
        const R = W.rng.hist;
        let best = null;
        for (let tries = 0; tries < 420; tries++) {
          const spread = act ? (tries < 200 ? 170 : 380) : 360;
          const x = near ? clamp(near.x + rr(R, -spread, spread), -2600, 2600) : rr(R, -2600, 2600);
          const z = near ? clamp(near.z + rr(R, -spread, spread), -2600, 2600) : rr(R, -2600, 2600);
          const gi = idx(Math.round(worldToGrid(x)), Math.round(worldToGrid(z)));
          if (W.waterMask[gi]) continue;
          const h = W.H[gi];
          if (h < 3 || h > (act ? 430 : 380)) continue;
          if (slopeAt(x, z) > (act ? 0.19 : 0.14)) continue;
          const dW = W.distWater[gi] * CELL;
          // a chartered village will dig a well where God gave no river
          if (dW < (act ? 25 : 60) || dW > (act ? 2600 : 650)) continue;
          let dNear = 1e9;
          W.settlements.forEach(o => { dNear = Math.min(dNear, dist2d(x, z, o.x, o.z)); });
          if (dNear < (act ? 310 : (near ? 420 : 640))) continue;
          let farm = 0, tot = 0;
          for (let k = 0; k < 40; k++) {
            const a = k / 40 * Math.PI * 2, r2 = 90 + (k % 4) * 70;
            const g2 = idx(Math.round(worldToGrid(clamp(x + Math.cos(a) * r2, -2990, 2990))), Math.round(worldToGrid(clamp(z + Math.sin(a) * r2, -2990, 2990))));
            tot++; if (W.B[g2] === 1) farm++;
          }
          const score = farm / tot * 2 + clamp01(1 - dW / 500) + rr(R, 0, 0.25);
          if (act) {
            // the crown pointed here: any dry, walkable, uncrowded ground will do —
            // thin land simply makes a thin village, which is its own lesson
            const dClick = dist2d(x, z, near.x, near.z);
            if (!best || dClick < best.dClick) best = { x, z, score, dClick };
          } else {
            if (!best || score > best.score) best = { x, z, score };
            if (best.score > 1.5 && tries > 100) break;
          }
        }
        if (!best || (!act && best.score < (near ? 0.42 : 0.7))) {
          if (act) chron('crown', 'Những người khảo sát của hoàng gia đã đi quanh vùng đất được chọn và tuyên bố nơi này không phù hợp cho một hiến chương — quá dốc, quá ẩm ướt, hoặc quá gần láng giềng. Viên thư ký vẫn đút túi khoản phí của mình.', near.x, near.z, 4);
          return false;
        }
        const s = {
          name: NAME.place(R, false), kind: 'village',
          x: best.x, z: best.z, y: hAt(best.x, best.z),
          pop: 0, R: 56, harbor: false, fieldAng: rr(R, 0, Math.PI),
          entries: [], streets: [], buildings: [], props: [], segs: [],
          historyTags: { besieged: 0, plague: 0, trade: 0, fire: 0 }
        };
        // the road comes first, then the village grows around its end
        let nearest = null, nd = 1e9;
        W.settlements.forEach(o => { const d = dist2d(s.x, s.z, o.x, o.z); if (d < nd) { nd = d; nearest = o; } });
        const path = resample(chaikin(chaikin(roadAstar(s.x, s.z, nearest.x, nearest.z))), 24);
        const rd = { pts: path, from: s, to: nearest, major: false };
        W.roads.push(rd);
        bridgeRoad(rd);   // new roads cross rivers on bridges, same as the old
        W.settlements.push(s);
        registerRoadEntries(rd);
        planStreetsFor(s, R);
        // settlers walk in from the most crowded place
        let src = null, worst = 0;
        W.settlements.forEach(o => { if (o !== s && o.landPop) { const c = o.pop / o.landPop; if (c > worst) { worst = c; src = o; } } });
        const movers = src ? Math.min(70, src.pop * 0.05) : 40;
        if (src) src.pop -= movers;
        s.pop = 25 + movers;
        s.owner = nearest.owner !== undefined ? nearest.owner : -1;
        initSettlementEconomy(s);
        s.stores.grain = s.pop * 85;
        tryGrowBuildings(s, 10);
        s.props = [{ t: 'well', x: s.x, z: s.z }, { t: 'hay', x: s.x + 7, z: s.z + 5, ry: 0 }, { t: 'stall', x: s.x + 5, z: s.z - 6, ry: rr(R, 0, 6.28), col: pick(R, PAL.canopyA) }];
        clearTreesAround(s, s.R * 1.15);
        buildSettlementMeshes(s);
        updateTerritoryDisc();
        addLabel(s);
        buildTradeRoutes();
        W.roadsDirty = true;
        W.treasury -= 150;
        // the new road cuts through the woods, not under them
        for (let i = 0; i < rd.pts.length; i += 2) clearTreesAround(rd.pts[i], 13);
        if (near && !near.act) {
          s.buildings.push({ t: ARCH.TAVERN, x: s.x + 7, z: s.z + 6, ry: rr(R, 0, 6.28), tier: 2, sc: 1 });
          W.rebuildQueue.add(s);
          chron('realm', T.inn(s), s.x, s.z);
        } else if (near && near.act) {
          chron('crown', 'Với hiến chương và tiền bạc, ' + s.name + ' đã được thành lập tại nơi hoàng gia chỉ định; mùa đông đầu tiên sẽ phán xét quyết định này.', s.x, s.z, 5);
        } else {
          chron('realm', T.founding(s, src || nearest), s.x, s.z);
        }
        return true;
      }
      function tryGrowBuildings(s, n) {
        const R = W.rng.hist;
        let added = 0, guard = 0;
        while (added < n && guard++ < 70) {
          const seg = pick(R, s.segs);
          if (!seg) break;
          const dxs = seg.bx - seg.ax, dzs = seg.bz - seg.az;
          const len = Math.hypot(dxs, dzs);
          if (len < 4) continue;
          const t = rr(R, 0.1, 0.9);
          const nx = -dzs / len, nz = dxs / len;
          const side = chance(R, 0.5) ? 1 : -1;
          const depth = rr(R, 7.5, 10.5);
          const off = seg.w / 2 + depth / 2 + rr(R, 0.4, 1.6);
          const bx = seg.ax + dxs * t + nx * off * side, bz = seg.az + dzs * t + nz * off * side;
          if (dist2d(bx, bz, s.x, s.z) > (s.growR || s.R)) continue;
          const gi = idx(Math.round(worldToGrid(bx)), Math.round(worldToGrid(bz)));
          if (W.distWater[gi] * CELL < 9) continue;
          const h0 = hAt(bx, bz);
          if (h0 < SEA_Y + 0.9) continue;   // no houses below the tide line
          let ok = true;
          for (let c = 0; c < 4; c++) {
            if (Math.abs(hAt(bx + [4, -4, 4, -4][c], bz + [4, 4, -4, -4][c]) - h0) > 4.2) { ok = false; break; }
          }
          if (!ok) continue;
          for (const b of s.buildings) { if (dist2d(bx, bz, b.x, b.z) < 7.4) { ok = false; break; } }
          if (ok) for (const p of s.props) { if (dist2d(bx, bz, p.x, p.z) < 3.4) { ok = false; break; } }
          if (!ok) continue;
          const dd = dist2d(bx, bz, s.x, s.z) / s.R;
          const tier = clamp(Math.round(1 + s.prosperity * 1.6 + rr(R, -0.4, 0.6)), 1, 3);
          const t2 = dd < 0.35 ? pick(R, [ARCH.SHOP, ARCH.HOUSE, ARCH.HOUSE, ARCH.TAVERN])
            : pick(R, [ARCH.HOUSE, ARCH.HOUSE, ARCH.HOUSE, ARCH.LONGHOUSE, ARCH.GRANARY]);
          s.buildings.push({ t: t2, x: bx, z: bz, ry: Math.atan2(nx * side, nz * side) + Math.PI, tier, sc: rr(R, 0.92, 1.1) });
          added++;
        }
        if (added) {
          W.rebuildQueue.add(s);
          s.grownCount += added;
          if (s.grownCount >= 20) {
            s.grownCount = 0;
            chron('realm', T.growth(s), s.x, s.z);
          }
        }
      }

      /* ---------- politics: the crown, the houses, and their wars ---------- */
      Object.assign(T, {
        reign(n) { return 'Nơi đây bắt đầu những năm trị vì của ' + monarchTitle(n) + '.'; },
        crownDied(n, cause) { return monarchTitle(n) + ' băng hà do ' + cause + ', hưởng thọ ' + Math.floor(n.age) + ' tuổi. Cả vương quốc nín thở.'; },
        died(n, cause) { return nName(n) + (n.role ? ', ' + n.role + ',' : '') + ' qua đời vì ' + cause + ', thọ ' + Math.floor(n.age) + ' tuổi.'; },
        born(kid, father) { return 'Một đứa trẻ, ' + kid.given + ', đã được sinh ra bởi ' + nName(father) + '; tiếng chuông chúc mừng vang lên khắp nơi.'; },
        wed(a, b) { return nName(a) + ' đã kết duyên cùng ' + nName(b) + '; những bữa tiệc linh đình được tổ chức đến cạn cả rượu vang.'; },
        regency(heir, regent) { return 'Người thừa kế, ' + heir.given + ', vẫn chưa đến tuổi trưởng thành. ' + nName(regent) + ' tạm thời cai trị dưới tư cách Nhiếp Chính, trong khi các đại gia tộc đang theo dõi sát sao.'; },
        crisis() { return 'Ngai vàng vô chủ — không một giọt máu hoàng gia nào còn sống sót. Các đại gia tộc đang nhòm ngó chiếc ngai trống rỗng.'; },
        councilCrown(n) { return 'Không tìm được giải pháp nào tốt hơn, hội đồng các gia tộc đã quyết định dâng vương miện cho ' + nName(n) + '.'; },
        warDeclared(rebels, spark) { return rebels.map(houseName).join(' và ') + ' ' + (rebels.length > 1 ? 'đã' : 'đã') + ' giương cao ngọn cờ chống lại hoàng gia — ' + spark + '. Chiến tranh nổ ra.'; },
        battle(win, lose, site, cas) {
          return pick(W.rng.hist, [
            'Trận chiến đã diễn ra ác liệt gần ' + site + ': quân cờ của ' + win + ' đánh tan lực lượng của ' + lose + ', và ' + cas + ' xác người nằm lại trên chiến trường.',
            'Tại ' + site + ', đạo quân của ' + lose + ' đã bị đánh lùi bởi ' + win + '; lũ quạ được một bữa no nê.']);
        },
        epithet(n) { return 'Với những chiến công trên chiến trường, giờ đây người ta vinh danh ngài là ' + n.given + ' ' + n.epithet + '.'; },
        cmdrFell(n, site) { return nName(n) + ' đã ngã xuống trong trận chiến gần ' + site + '.'; },
        siege(s, side) { return 'Những lá cờ của ' + side + ' đang cắm trước ' + s.name + '; cổng thành bị phong tỏa và các giếng nước đang cạn dần.'; },
        captured(s, side, sack) {
          return sack
            ? s.name + ' đã bị ' + side + ' chiếm đóng và cướp phá; khói lửa bốc lên suốt ba ngày đêm.'
            : s.name + ' đã đầu hàng trước ' + side + ' và phải treo cờ mới.';
        },
        peaceRebelWin(n) { return 'Chiến tranh kết thúc. Triều đại cũ bị lật đổ, và ' + monarchTitle(n) + ' lên ngôi bằng sức mạnh quân sự.'; },
        peaceCrownWin(hi) { return 'Cuộc nổi dậy bị dập tắt. Gia tộc ' + houseName(hi) + ' bị tước bỏ mọi đất đai và tên gọi, huy hiệu bị xóa khỏi sổ sách.'; },
        peaceExhaust() { return 'Một nền hòa bình ảm đạm: cả hai phe đều kiệt quệ máu xương mà chẳng chiếm được tấc đất nào. Các học giả đành miễn cưỡng gọi đó là chiến thắng.'; },
        assassinated(n) { return monarchTitle(n) + ' được tìm thấy đã chết vào tảng sáng — một nhát dao trong bóng tối. Kẻ thủ ác không bị tóm, mọi kẻ đều bị tình nghi.'; },
        riot(s) { return 'Bạo loạn nổ ra ở ' + s.name + '; các gian hàng bị thiêu rụi trước khi trật tự được vãn hồi bằng bạo lực.'; },
        grudge(a, b) { return houseName(a) + ' nuôi mối tư thù với ' + houseName(b) + '; những lời lẽ lạnh nhạt thường xuyên xuất hiện tại các bữa tiệc.' + (W.houses[a].charge === W.houses[b].charge ? ' Thật trớ trêu khi cả hai mang chung một biểu tượng.' : ''); }
      });
      function notable(id) { return id == null ? null : W.notables.find(n => n.id === id); }
      function livingChildren(n) { return W.notables.filter(k => k.alive && k.parent === n.id).sort((a, b) => b.age - a.age); }
      function mightOf(hi) {
        let m = 0;
        W.settlements.forEach(s => { if (s.owner === hi) m += s.pop; });
        return Math.round(m);
      }
      function addGrudge(a, b) {
        const h = W.houses[a];
        h.grudges[b] = (h.grudges[b] || 0) + 1;
        if (h.grudges[b] === 1) chron('crown', T.grudge(a, b), null, null);
      }
      function killNotable(n, cause, day, killerId) {
        if (!n || !n.alive) return;
        n.alive = false;
        if (n.id === W.chroniclerId) assignChronicler();
        if (typeof logEvent === 'function') {
          const actors = killerId ? [killerId, n.id] : [n.id];
          const houses = n.house >= 0 ? [n.house] : [];
          logEvent('kill', actors, houses, [], cause);
        }
        if (n.role === 'monarch') {
          chron('crown', T.crownDied(n, cause), W.settlements[0].x, W.settlements[0].z);

          if (!W.capitalRenamed && n.crownedDay && (day - n.crownedDay > 10800) && !W.pol.war && avgProsperity() > 0.6) {
            const badTraits = ['cruel', 'craven', 'dull', 'quarrelsome', 'greedy'];
            if (!n.traits.some(t => badTraits.includes(t))) {
              W.capitalRenamed = true;
              const s = W.settlements[0];
              const oldName = s.name;
              s.name = n.given + (W.rng.hist() > 0.5 ? 'grad' : 'chester');
              s.nameHistory.push({ name: s.name, fromDay: day });
              s.nameLockedUntil = day + 36000;
              chron('crown', `Để tưởng nhớ vị quân vương vĩ đại, người dân đồng lòng đổi tên thủ đô ${oldName} thành ${s.name}. Một vinh dự ngàn năm có một.`, s.x, s.z);
              if (typeof buildLabels === 'function') buildLabels();
            }
          }

          succession(day, cause);
          return;
        }
        const isHead = n.house >= 0 && W.houses[n.house] && W.houses[n.house].head === n.id;
        if (n.house === -1 || isHead || n.role) {
          chron('crown', T.died(n, cause), null, null);
        }
        if (isHead) {
          const heir = livingChildren(n).find(k => k.age >= 16) ||
            W.notables.find(k => k.alive && k.house === n.house && k.age >= 16 && k.id !== n.id);
          if (heir) { W.houses[n.house].head = heir.id; heir.role = 'head'; }
        }
        if (['High Priest', 'Master of Coin', 'Court Chronicler'].indexOf(n.role) >= 0) {
          makeNotable({ house: -2, age: rr(W.rng.hist, 35, 55), role: n.role, rng: W.rng.hist });
        }
        housesDirty();
      }
      function succession(day, cause) {
        const old = notable(W.pol.monarch);
        const heirs = old ? livingChildren(old) : [];
        const adult = heirs.find(k => k.age >= 16);
        W.pol.legitimacy = clamp(W.pol.legitimacy - (cause && cause.indexOf('blade') >= 0 ? 14 : 4), 5, 100);
        if (adult) { crownNotable(adult, day); return; }
        if (heirs.length) {
          const spn = old && old.spouse ? notable(old.spouse) : null;
          const regent = (spn && spn.alive) ? spn : notable(W.houses[0] && !W.houses[0].exiled ? W.houses[0].head : null);
          W.pol.regency = { heir: heirs[0].id, regent: regent ? regent.id : null };
          W.pol.monarch = heirs[0].id; heirs[0].role = 'monarch';
          W.pol.legitimacy = clamp(W.pol.legitimacy - 8, 5, 100);
          chron('crown', T.regency(heirs[0], regent || heirs[0]), W.settlements[0].x, W.settlements[0].z);
          updateMonarchChip();
          return;
        }
        // crisis: no heir of the blood
        W.pol.crisis = true;
        chron('crown', T.crisis(), W.settlements[0].x, W.settlements[0].z);
        let bi = -1, bs = -1e9;
        W.houses.forEach((h, i) => { if (!h.exiled) { const sc = h.loyalty + mightOf(i) * 0.01; if (sc > bs) { bs = sc; bi = i; } } });
        if (bi >= 0) {
          const nk = notable(W.houses[bi].head);
          chron('crown', T.councilCrown(nk), W.settlements[0].x, W.settlements[0].z);
          // the house ascends: its lands become crown lands, its name leaves the rolls
          nk.house = -1;
          W.notables.forEach(x => { if (x.alive && x.house === bi && (x.parent === nk.id || x.spouse === nk.id)) x.house = -1; });
          W.houses[bi].exiled = true;
          W.houses[bi].ascended = true;   // not disgrace: the house rose into the crown
          W.settlements.forEach(s => { if (s.owner === bi) { s.owner = -1; updateTerritoryDisc(s); } });
          W.crownSigil = {
            colA: W.houses[bi].colA, colB: W.houses[bi].colB, charge: W.houses[bi].charge,
            canvas: W.houses[bi].canvas, url: W.houses[bi].url
          };
          crownNotable(nk, day);
          W.pol.legitimacy = 38;
          W.houses.forEach((h, i) => { if (i !== bi && !h.exiled) h.loyalty = clamp(h.loyalty - 12, 0, 100); });
          maybeWar(day, 'an empty throne seized by council', 48);
        }
      }
      function crownNotable(n, day) {
        W.pol.monarch = n.id; n.role = 'monarch'; n.wasMonarch = true; n.crownedDay = day;
        W.pol.regency = null; W.pol.crisis = false;
        W.nameCounts[n.given] = (W.nameCounts[n.given] || 0) + 1;
        W.pol.legitimacy = clamp(W.pol.legitimacy + 14, 10, 92);
        if (typeof logEvent === 'function') logEvent('crowned', [n.id], n.house >= 0 ? [n.house] : [], [], '');
        // the crown cannot sit upon a struck name
        if (n.house >= 0 && W.houses[n.house] && W.houses[n.house].exiled && !W.houses[n.house].ascended) {
          W.houses[n.house].exiled = false;
          chron('crown', 'Gia tộc ' + W.houses[n.house].name + ' đã được phục hồi trên sổ sách — dòng máu của họ nay đã đội vương miện, và các thư ký đã sửa lại ghi chép cho phù hợp.', null, null, 6);
        }
        // every succession tests fealty — old oaths die with the old monarch
        W.houses.forEach(h => { if (!h.exiled) { h.loyalty = clamp(h.loyalty + rr(W.rng.hist, -13 * W.rates.aggression, 5), 2, 98); h.bond = false; } });
        // and some houses smell weakness in the change
        const mightFloor2 = Math.min(260, Math.max(60, W.realmPop * 0.03));
        W.houses.forEach((h, hi2) => {
          if (!W.pol.war && !h.exiled && h.loyalty < 46 && mightOf(hi2) > mightFloor2 && chance(W.rng.hist, 0.35 * W.rates.aggression))
            maybeWar(day, 'an oath withheld at the crowning', 46);
        });
        chron('reign', T.reign(n), W.settlements[0].x, W.settlements[0].z);
        updateMonarchChip();
        housesDirty();
      }

      // --- armies ---
      function armyMesh(hi, strength) {
        const gb = GB();
        const colHex = hi < 0 ? 0xc9a227 : parseInt(W.houses[hi].colA.slice(1), 16);
        const col = hexRGB(colHex);
        const steel = hexRGB(0x9aa2ac), dark = hexRGB(0x4a4038);
        // a host you can count: roughly one figure per seven men
        const n = clamp(Math.round((strength || 300) / 7), 12, 120);
        const wide = 6, R2 = makeStream('army' + (hi + 2) + '_' + n);
        for (let i = 0; i < n; i++) {
          const r2 = (i / wide) | 0, c2 = i % wide;
          const x = (c2 - (wide - 1) / 2) * 1.15 + rr(R2, -0.18, 0.18);
          const z = 2.0 - r2 * 1.05 + rr(R2, -0.14, 0.14);
          gbBox(gb, x, 0, z, 0.55, 1.7, 0.45, col, shade(steel, 1.05));
          if (i % 2 === 0) gbBox(gb, x + 0.3, 0, z - 0.1, 0.07, 2.7, 0.07, dark);
        }
        gbBox(gb, 0, 0, 3.4, 0.16, 5.2, 0.16, hexRGB(PAL.timber));
        const group = new THREE.Group();
        const soldiers = new THREE.Mesh(gbToGeometry(gb), MAT.world);
        soldiers.castShadow = true;
        group.add(soldiers);
        const cv = hi < 0 ? W.crownSigil.canvas : W.houses[hi].canvas;
        const tex = new THREE.CanvasTexture(cv);
        const ban = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.3),
          new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
        ban.position.set(1.45, 4.0, 3.4);
        group.add(ban);
        // the siege camp, shown when the host settles in
        const gbT = GB();
        const tent = hexRGB(0xcfc3a4);
        for (let k = 0; k < 4; k++) {
          const tx = -4 + (k % 2) * 3.4 + (k > 1 ? 1.4 : 0), tz = -5.5 - ((k / 2) | 0) * 3.2;
          gbGableRoof(gbT, tx, 0, tz, 2.0, 2.6, 1.5, shade(tent, 0.9 + 0.1 * (k % 3)), shade(tent, 0.8), 0.1);
        }
        gbBox(gbT, 0.6, 0, -6.5, 0.8, 0.35, 0.8, hexRGB(0x3d2f22), hexRGB(0xc96a2a)); // fire pit
        const camp = new THREE.Mesh(gbToGeometry(gbT), MAT.world);
        camp.castShadow = true;
        camp.visible = false;
        group.add(camp);
        group.userData.camp = camp;
        return group;
      }
      function battleDust(x, z, day) {
        const gb = GB();
        gbBlobOct(gb, 0, 2.0, 0, 3.4, 2.4, 3.4, [0.42, 0.39, 0.35], [0.66, 0.62, 0.55], [0, 0, 0], [0, 0, 0], 0.3);
        gbBlobOct(gb, 2.4, 3.0, 1.2, 2.2, 1.7, 2.2, [0.46, 0.43, 0.38], [0.7, 0.66, 0.6], [0, 0, 0], [0, 0, 0], 1.2);
        gbBlobOct(gb, -2.1, 2.7, -1.0, 1.9, 1.5, 1.9, [0.44, 0.41, 0.37], [0.68, 0.64, 0.57], [0, 0, 0], [0, 0, 0], 2.1);
        const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false });
        const m = new THREE.Mesh(gbToGeometry(gb), mat);
        m.position.set(x, hAt(x, z) + 1, z);
        m.renderOrder = 8;
        scene.add(m);
        W.fx.push({ mesh: m, mat, start: day });
      }
      function dropFx(f) {
        scene.remove(f.mesh);
        if (f.mesh.geometry && !f.mesh.geometry.userData.keep) f.mesh.geometry.dispose();
        f.mat.dispose();
        if (f.smoke) { scene.remove(f.smoke); f.smoke.geometry.dispose(); f.smat.dispose(); }
        W.fx.splice(W.fx.indexOf(f), 1);
      }
      function updateFx() {
        if (!W.fx) return;
        const now = W.clock.day, ms = performance.now();
        // every burning roof gets its flame, even if it caught while we looked away
        for (const s of W.settlements) {
          if (!s.fire) continue;
          for (const b of s.fire.burning) {
            if (W.fx.filter(f2 => f2.type === 'fire').length > 14) break;
            if (!W.fx.some(f2 => f2.type === 'fire' && f2.b === b)) fireFxFor(s, b);
          }
        }
        // plague pyres appear and vanish with the sickness
        for (const s of W.settlements) {
          const has = W.fx.some(f => f.type === 'pyre' && f.s === s);
          if (s.inf > 0.08 && !has && scene) {
            const sm = new THREE.MeshBasicMaterial({ color: 0x4a423a, transparent: true, opacity: 0.42, depthWrite: false });
            const gb = GB();
            gbBlobOct(gb, 0, 0, 0, 2.6, 2, 2.6, [0.24, 0.22, 0.2], [0.4, 0.38, 0.35], [0, 0, 0], [0, 0, 0], 0.7);
            const mesh = new THREE.Mesh(gbToGeometry(gb), sm);
            mesh.position.set(s.x + 14, hAt(s.x, s.z) + 7, s.z + 10);
            mesh.renderOrder = 8;
            scene.add(mesh);
            W.fx.push({ type: 'pyre', s, mesh, mat: sm, phase: Math.random() * 6, baseY: hAt(s.x, s.z) + 5 });
          }
        }
        for (const f of W.fx.slice()) {
          const vis = clamp(CAM.radius / 320, 1, 4.5);   // fires must read from the air
          if (f.type === 'fire') {
            const alive = f.s.fire && f.s.fire.burning.indexOf(f.b) >= 0;
            if (!alive) { dropFx(f); continue; }
            const fl = (0.8 + 0.35 * Math.sin(ms * 0.014 + f.phase) + 0.15 * Math.sin(ms * 0.041 + f.phase * 2)) * vis;
            f.mesh.scale.set(fl, (0.8 + fl * 0.35) * vis, fl);
            f.mat.opacity = 0.65 + 0.25 * Math.sin(ms * 0.02 + f.phase);
            const t = ((ms * 0.00035 + f.phase) % 1);
            f.smoke.position.y = f.baseY + 9 + t * (26 + vis * 14);
            f.smoke.scale.setScalar((0.8 + t * 1.8) * vis);
            f.smat.opacity = 0.42 * (1 - t);
          } else if (f.type === 'pyre') {
            if (!f.s.inf || f.s.inf < 0.05) { dropFx(f); continue; }
            const t = ((ms * 0.00025 + f.phase) % 1);
            f.mesh.position.y = f.baseY + t * (30 + vis * 12);
            f.mesh.scale.setScalar((0.7 + t * 2) * vis);
            f.mat.opacity = 0.42 * (1 - t) * clamp01(f.s.inf * 4);
          } else if (f.type === 'hearth') {
            if (CAM.radius > 620 || ms - f.born > 26000) { dropFx(f); continue; }
            const t = ((ms * 0.0004 + f.phase) % 1);
            f.mesh.position.y = f.baseY + t * 9;
            f.mesh.scale.setScalar(0.6 + t * 1.1);
            f.mat.opacity = 0.22 * (1 - t);
          } else {
            const age = now - f.start;
            if (age > 2.6) { dropFx(f); continue; }
            f.mesh.scale.setScalar(1 + age * 1.1);
            f.mat.opacity = 0.5 * Math.max(0, 1 - age / 2.6);
          }
        }
      }
      // --- precipitation ---
      function buildPrecip() {
        const n = 1500;
        const arr = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          arr[i * 3] = Math.random() * 560 - 280;
          arr[i * 3 + 1] = Math.random() * 260;
          arr[i * 3 + 2] = Math.random() * 560 - 280;
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        W.precipMat = new THREE.PointsMaterial({
          color: 0x9fb3c4, size: 1.8, transparent: true, opacity: 0.45,
          sizeAttenuation: true, depthWrite: false
        });
        W.precip = new THREE.Points(g, W.precipMat);
        W.precip.frustumCulled = false;
        W.precip.renderOrder = 12;
        W.precip.visible = false;
        scene.add(W.precip);
      }
      function precipFrame(dt) {
        if (!W.precip) return;
        const wst = W.weather ? W.weather.state : 'clear';
        const mode = (wst === 'rain' || wst === 'storm') ? 'rain' : wst === 'snow' ? 'snow' : null;
        if (!mode) { W.precip.visible = false; return; }
        W.precip.visible = true;
        W.precip.position.set(CAM.focus.x, Math.max(0, hAt(CAM.focus.x, CAM.focus.z)), CAM.focus.z);
        const pos = W.precip.geometry.attributes.position;
        const fall = mode === 'rain' ? (wst === 'storm' ? 210 : 150) : 13;
        const wind = W.weather.wind || 0;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) - fall * dt;
          if (y < 0) y += 260;
          pos.setY(i, y);
          let x = pos.getX(i) + (mode === 'rain' ? Math.cos(wind) * 24 * dt : Math.sin(y * 0.09 + i) * 0.25);
          if (x > 280) x -= 560; if (x < -280) x += 560;
          pos.setX(i, x);
        }
        pos.needsUpdate = true;
        W.precipMat.color.setHex(mode === 'rain' ? 0x9fb3c4 : 0xf4f6fa);
        W.precipMat.size = mode === 'rain' ? 1.7 : 2.7;
        W.precipMat.opacity = mode === 'rain' ? 0.42 : 0.72;
      }
      // --- the dragon's lair: a cave mouth, spilled gold, old bones ---
      function buildLair() {
        if (!W.peak) return;
        const gb = GB();
        const rock = hexRGB(0x6e675e), dark = hexRGB(0x111010);
        gbBlobOct(gb, -6.5, 2.5, 0, 5.5, 6.5, 5, shade(rock, 0.78), rock, [0, 0, 0], [0, 0, 0], 0.4);
        gbBlobOct(gb, 6.5, 2.5, 0.5, 5.5, 7, 5, shade(rock, 0.72), rock, [0, 0, 0], [0, 0, 0], 1.3);
        gbBlobOct(gb, 0, 8, -0.5, 7.5, 4.5, 4.5, shade(rock, 0.85), shade(rock, 1.05), [0, 0, 0], [0, 0, 0], 2.2);
        gbQuad(gb, [-4.4, 0, 1.6], [4.4, 0, 1.6], [3.4, 6.5, 0.8], [-3.4, 6.5, 0.8], dark);
        const gold = hexRGB(0xd8a832);
        gbBlobOct(gb, 0, 0.6, 5.5, 3.6, 1.2, 2.8, shade(gold, 0.78), gold, [0, 0, 0], [0, 0, 0], 0.6);
        gbBlobOct(gb, 2.8, 0.35, 7.5, 1.7, 0.7, 1.4, shade(gold, 0.85), shade(gold, 1.12), [0, 0, 0], [0, 0, 0], 1.9);
        gbBox(gb, -3.2, 0, 8, 0.26, 0.26, 3.4, hexRGB(0xd8d2c2));
        gbBox(gb, -2.3, 0, 9, 0.22, 0.22, 2.3, hexRGB(0xcfc8b8));
        gbBox(gb, -4, 0.1, 9.4, 0.9, 0.5, 0.7, hexRGB(0xd2ccbc));   // a skull, more or less
        const mesh = new THREE.Mesh(gbToGeometry(gb), MAT.world);
        const ry = Math.atan2(-W.peak.x, -W.peak.z);   // the mouth faces the realm
        mesh.position.set(W.peak.x, hAt(W.peak.x, W.peak.z) - 1, W.peak.z);
        mesh.rotation.y = ry;
        mesh.castShadow = true;
        scene.add(mesh);
        W.lairPos = { x: W.peak.x, z: W.peak.z, ry };
      }
      // --- the dragon, in the flesh ---
      function ensureDragonMesh() {
        const D = W.dragon;
        if (D.mesh) { D.mesh.visible = true; return; }
        const g = new THREE.Group();
        const gb = GB();
        const hide = hexRGB(0x4a2028), belly = hexRGB(0x8a5a42);
        gbBlobOct(gb, 0, 0, 0, 3.4, 2.4, 9.5, hide, belly, [0, 0, 0], [0, 0, 0], 0.3);
        gbBox(gb, 0, 0.8, 9.6, 1.7, 1.7, 3.2, hide, belly);
        gbBlobOct(gb, 0, 0.2, -10, 1.1, 0.8, 4.5, hide, hide, [0, 0, 0], [0, 0, 0], 1.1);
        const core = new THREE.Mesh(gbToGeometry(gb), MAT.world);
        core.castShadow = true;
        g.add(core);
        const wmat = new THREE.MeshBasicMaterial({ color: 0x5c2a30, side: THREE.DoubleSide, transparent: true, opacity: 0.94 });
        const wgeo = new THREE.BufferGeometry();
        wgeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 2, 17, 3, -5, 14, 2, 5], 3));
        wgeo.computeVertexNormals();
        const wingL = new THREE.Mesh(wgeo, wmat);
        const wingR = new THREE.Mesh(wgeo, wmat);
        wingR.scale.x = -1;
        g.add(wingL); g.add(wingR);
        g.userData.wings = [wingL, wingR];
        D.mesh = g;
        scene.add(g);
      }
      function dragonFrame(nowMs) {
        const D = W.dragon;
        if (!D) return;
        if (!D.mesh && !D.dead && W.rates.myth) ensureDragonMesh();
        if (!D.mesh) return;
        if (D.dead || !W.rates.myth) { D.mesh.visible = false; return; }
        if (D.state === 'sleeping') {
          // curled on the hoard at the cave mouth, breathing
          D.mesh.visible = true;
          const L = W.lairPos || { x: D.lair.x, z: D.lair.z, ry: 0 };
          const fx2 = Math.sin(L.ry), fz2 = Math.cos(L.ry);
          D.mesh.position.set(L.x + fx2 * 9, hAt(L.x + fx2 * 9, L.z + fz2 * 9) + 1.2, L.z + fz2 * 9);
          D.mesh.rotation.y = L.ry + Math.PI * 0.85;
          const breathe = 1 + Math.sin(nowMs * 0.0012) * 0.025;
          D.mesh.scale.set(0.85, 0.85 * breathe, 0.85);
          D.mesh.userData.wings[0].rotation.z = 1.25;
          D.mesh.userData.wings[1].rotation.z = -1.25;
          return;
        }
        D.mesh.visible = true;
        D.mesh.scale.set(1, 1, 1);
        const t = clamp((W.clock.day - D.phaseStart) / D.phaseDur, 0, 1);
        const lair = { x: D.lair.x, y: hAt(D.lair.x, D.lair.z) + 40, z: D.lair.z };
        const tg = D.target || W.settlements[0];
        let px, py, pz, hx, hz;
        if (D.state === 'raiding') {
          const ang = t * Math.PI * 4;
          px = tg.x + Math.cos(ang) * 210;
          pz = tg.z + Math.sin(ang) * 210;
          py = hAt(tg.x, tg.z) + 170 - t * 70;
          hx = -Math.sin(ang); hz = Math.cos(ang);
        } else {
          const out = D.state === 'outbound';
          const a0 = out ? lair : { x: tg.x, y: hAt(tg.x, tg.z) + 120, z: tg.z };
          const b0 = out ? { x: tg.x, y: hAt(tg.x, tg.z) + 120, z: tg.z } : lair;
          const mid = { x: (a0.x + b0.x) / 2, y: Math.max(a0.y, b0.y) + 460, z: (a0.z + b0.z) / 2 };
          const u = 1 - t;
          px = u * u * a0.x + 2 * u * t * mid.x + t * t * b0.x;
          py = u * u * a0.y + 2 * u * t * mid.y + t * t * b0.y;
          pz = u * u * a0.z + 2 * u * t * mid.z + t * t * b0.z;
          hx = 2 * (u * (mid.x - a0.x) + t * (b0.x - mid.x));
          hz = 2 * (u * (mid.z - a0.z) + t * (b0.z - mid.z));
        }
        D.mesh.position.set(px, py, pz);
        D.mesh.rotation.y = Math.atan2(hx, hz);
        const flap = Math.sin(nowMs * 0.0085) * 0.55;
        D.mesh.userData.wings[0].rotation.z = flap;
        D.mesh.userData.wings[1].rotation.z = -flap;
      }
      // --- the comet ---
      function ensureCometMesh() {
        if (W.cometMesh) return;
        const g = new THREE.Group();
        const head = new THREE.Mesh(new THREE.SphereGeometry(16, 10, 8),
          new THREE.MeshBasicMaterial({ color: 0xfff6da, fog: false }));
        const tail = new THREE.Mesh(new THREE.ConeGeometry(9, 190, 8),
          new THREE.MeshBasicMaterial({ color: 0xd8e4ff, transparent: true, opacity: 0.5, fog: false }));
        tail.rotation.z = Math.PI / 2;
        tail.position.x = -100;
        g.add(head); g.add(tail);
        g.renderOrder = -3;
        scene.add(g);
        W.cometMesh = g;
      }
      function cometFrame(nowMs) {
        if (!W.comet) return;
        const t = (nowMs - W.comet.startMs) / W.comet.dur;
        if (t >= 1) {
          if (W.cometMesh) {
            scene.remove(W.cometMesh);
            W.cometMesh.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
            W.cometMesh = null;
          }
          W.comet = null;
          return;
        }
        ensureCometMesh();
        const x = -2900 + t * 5800;
        const z = -1400 + t * 2600;
        const y = 1450 + Math.sin(Math.PI * t) * 550;
        W.cometMesh.position.set(x, y, z);
        W.cometMesh.rotation.y = Math.atan2(5800, 2600);
      }
      /* ---------- ambient life: sheep, birds, hearth smoke ---------- */
      function buildAmbient() {
        const R = W.rng.amb;
        W.sheep = []; W.birds = [];
        // sheep near farming settlements
        const gbS = GB();
        gbBlobOct(gbS, 0, 0.5, 0, 0.55, 0.42, 0.78, hexRGB(0xcfc9bb), hexRGB(0xefe9dc), [0, 0, 0], [0, 0, 0], 0.3);
        gbBox(gbS, 0, 0.28, 0.58, 0.22, 0.3, 0.26, hexRGB(0x3d362e));
        const geoS = gbToGeometry(gbS);
        const flocks = [];
        W.settlements.forEach(s => {
          if (s.geo && s.geo.farm > 0.5 && flocks.length < 7 && chance(R, 0.8)) {
            const a = rr(R, 0, 6.28), d = s.R * 1.3 + rr(R, 40, 140);
            const fx2 = s.x + Math.cos(a) * d, fz2 = s.z + Math.sin(a) * d;
            const gi = idx(Math.round(worldToGrid(clamp(fx2, -2900, 2900))), Math.round(worldToGrid(clamp(fz2, -2900, 2900))));
            if (!W.waterMask[gi] && slopeAt(fx2, fz2) < 0.3) flocks.push({ x: fx2, z: fz2, n: ri(R, 5, 9) });
          }
        });
        let total = 0;
        flocks.forEach(f => total += f.n);
        if (total) {
          const inst = new THREE.InstancedMesh(geoS, MAT.world, total);
          const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e2 = new THREE.Euler();
          const v = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
          let i = 0;
          flocks.forEach(f => {
            for (let k = 0; k < f.n; k++) {
              const sx = f.x + rr(R, -26, 26), sz = f.z + rr(R, -26, 26);
              W.sheep.push({ i, x: sx, z: sz, hx: f.x, hz: f.z, a: rr(R, 0, 6.28), t: rr(R, 0, 9) });
              e2.set(0, rr(R, 0, 6.28), 0); q.setFromEuler(e2);
              m4.compose(new THREE.Vector3(sx, hAt(sx, sz), sz), q, v);
              inst.setMatrixAt(i, m4);
              col.setRGB(rr(R, 0.92, 1.05), rr(R, 0.9, 1.02), rr(R, 0.88, 1));
              inst.setColorAt(i, col);
              i++;
            }
          });
          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
          inst.castShadow = true;
          inst.frustumCulled = false;
          scene.add(inst);
          W.sheepMesh = inst;
        }
        // two lazy wheels of birds
        const gbB = GB();
        gbTri(gbB, -0.9, 0, 0, 0.9, 0, 0, 0, 0.12, 0.55, [0.16, 0.15, 0.16]);
        gbTri(gbB, 0.9, 0, 0, -0.9, 0, 0, 0, 0.12, 0.55, [0.1, 0.1, 0.11]);
        const geoB = gbToGeometry(gbB);
        const nb = 22;
        W.birdMesh = new THREE.InstancedMesh(geoB, MAT.world, nb);
        const wcol = new THREE.Color(1, 1, 1);
        for (let i = 0; i < nb; i++) {
          W.birds.push({ i, f: i < 11 ? 0 : 1, ph: rr(R, 0, 6.28), r: rr(R, 10, 60), h: rr(R, 28, 64) });
          W.birdMesh.setColorAt(i, wcol);
        }
        const rvMid = W.rivers[0] ? W.rivers[0].pts[(W.rivers[0].pts.length / 2) | 0] : W.settlements[0];
        W.birdFlocks = [
          { cx: W.settlements[0].x, cz: W.settlements[0].z, a: 0, sp: 0.10 },
          { cx: rvMid.x, cz: rvMid.z, a: 2.2, sp: 0.085 }
        ];
        W.birdMesh.instanceMatrix.needsUpdate = true;
        if (W.birdMesh.instanceColor) W.birdMesh.instanceColor.needsUpdate = true;
        W.birdMesh.frustumCulled = false;
        scene.add(W.birdMesh);
      }
      function ambientFrame(dt, nowMs) {
        const m4 = _grow4, q = _growQ, e2 = _growE, v = _growV;
        // sheep graze and drift
        if (W.sheepMesh && CAM.radius < 2200) {
          for (const sh of W.sheep) {
            sh.t -= dt;
            if (sh.t <= 0) { sh.t = 4 + Math.random() * 7; sh.a = Math.random() * 6.28; }
            let nx = sh.x + Math.sin(sh.a) * 0.9 * dt, nz = sh.z + Math.cos(sh.a) * 0.9 * dt;
            if (dist2d(nx, nz, sh.hx, sh.hz) > 46) { sh.a += Math.PI; }
            else { sh.x = nx; sh.z = nz; }
            e2.set(0, sh.a, 0); q.setFromEuler(e2);
            v.set(1, 1, 1);
            m4.compose(new THREE.Vector3(sh.x, hAt(sh.x, sh.z), sh.z), q, v);
            W.sheepMesh.setMatrixAt(sh.i, m4);
          }
          W.sheepMesh.instanceMatrix.needsUpdate = true;
        }
        // birds wheel over keep and river
        if (W.birdMesh) {
          W.birdFlocks.forEach(f => { f.a += dt * f.sp; });
          for (const b of W.birds) {
            const f = W.birdFlocks[b.f];
            const ang = f.a + b.ph;
            const x = f.cx + Math.cos(ang) * (110 + b.r);
            const z = f.cz + Math.sin(ang) * (110 + b.r);
            const y = hAt(f.cx, f.cz) + b.h + Math.sin(nowMs * 0.001 + b.ph * 3) * 6;
            e2.set(0, -ang, Math.sin(nowMs * 0.02 + b.ph * 7) * 0.5);
            q.setFromEuler(e2);
            const s2 = clamp(CAM.radius / 400, 1, 3);
            v.set(s2, s2, s2);
            m4.compose(new THREE.Vector3(x, y, z), q, v);
            W.birdMesh.setMatrixAt(b.i, m4);
          }
          W.birdMesh.instanceMatrix.needsUpdate = true;
        }
        // hearth smoke when the camera comes close to a living settlement
        if (CAM.radius < 420 && scene) {
          const near = nearestSettlement(CAM.focus.x, CAM.focus.z);
          if (near.s && near.d < 420 && near.s.buildings.length) {
            const s = near.s;
            if (W.fx.filter(f => f.type === 'hearth' && f.s === s).length < 3) {
              const b = s.buildings[(Math.random() * s.buildings.length) | 0];
              const sm = new THREE.MeshBasicMaterial({ color: 0x9a948c, transparent: true, opacity: 0.22, depthWrite: false });
              const gb2 = GB();
              gbBlobOct(gb2, 0, 0, 0, 0.8, 0.95, 0.8, [0.5, 0.49, 0.47], [0.68, 0.67, 0.65], [0, 0, 0], [0, 0, 0], 0.4);
              const mesh = new THREE.Mesh(gbToGeometry(gb2), sm);
              mesh.position.set(b.x, hAt(b.x, b.z) + 6, b.z);
              mesh.renderOrder = 8;
              scene.add(mesh);
              W.fx.push({ type: 'hearth', s, mesh, mat: sm, phase: Math.random() * 6, baseY: hAt(b.x, b.z) + 5.5, born: nowMs });
            }
          }
        }
      }
      function rebuildRivers() {
        if (!W.riverMeshes) return;
        for (const rm of W.riverMeshes) {
          const g = riverGeo(rm.rv, W.floodF);
          if (!g) continue;
          rm.mesh.geometry.dispose();
          rm.mesh.geometry = g;
        }
      }
      function updateWarStrip() {
        const el = document.getElementById('warStrip');
        if (!el) return;
        if (!W || !W.pol || !W.pol.war) { el.classList.add('hidden'); return; }
        el.classList.remove('hidden');
        const w = W.pol.war;
        el.textContent = '⚔ ' + w.rebels.map(houseName).join(' & ') + ' against the Crown · the war stands at ' +
          (w.score > 0 ? '+' : '') + Math.round(w.score);
      }
      function makeStraightRoute(a, b) {
        const d = dist2d(a.x, a.z, b.x, b.z);
        return { pts: [{ x: a.x, z: a.z }, { x: b.x, z: b.z }], cum: [0, d], dist: d };
      }
      function spawnArmy(hi, side, from, target, day) {
        const R = W.rng.hist;
        let pool = 0;
        W.settlements.forEach(s => { if (s.owner === hi) pool += s.pop; });
        const strength = clamp(Math.round(pool * 0.16), 100, 850);
        W.settlements.forEach(s => { if (s.owner === hi && pool > 0) s.pop = Math.max(20, s.pop - strength * 0.6 * (s.pop / pool)); });
        let cmdr = hi >= 0 ? notable(W.houses[hi].head) : notable(W.pol.monarch);
        if (cmdr) {
          const kids = livingChildren(cmdr).filter(k => k.age >= 16);
          if ((cmdr.age > 58 || cmdr.age < 16) && kids.length) cmdr = kids[0];
        }
        const si = W.settlements.indexOf(from), di = W.settlements.indexOf(target);
        const route = W.routes.get(si + '>' + di) || makeStraightRoute(from, target);
        const a = {
          kind: 'army', hi, side, strength, morale: 0.8,
          commander: cmdr ? cmdr.id : null,
          from, target, route, departDay: day, speed: 210,
          state: 'march', holdUntil: 0, pos: { x: from.x, z: from.z },
          mesh: armyMesh(hi, strength)
        };
        a.mesh.position.set(from.x, hAt(from.x, from.z), from.z);
        scene.add(a.mesh);
        W.armies.push(a);
        return a;
      }
      function disbandArmy(a, home) {
        const dst = home || a.from || W.settlements[0];
        dst.pop += a.strength * 0.6;
        scene.remove(a.mesh);
        a.mesh.traverse(o => {
          if (o.geometry) o.geometry.dispose();
          if (o.material && o.material !== MAT.world) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
        });
        const i = W.armies.indexOf(a);
        if (i >= 0) W.armies.splice(i, 1);
        if (CAM.follow === a) CAM.follow = null;
      }
      function armyPos(a, day) {
        if (a.state === 'march' && a.route) {
          const d = clamp((day - a.departDay) * a.speed, 0, a.route.dist);
          const p = routePos(a.route, d);
          a.pos = { x: p.x, z: p.z };
        }
        return a.pos;
      }
      function updateArmies() {
        const now = W.clock.day;
        for (const a of W.armies) {
          const p = armyPos(a, now);
          a.mesh.position.set(p.x, roadY(p.x, p.z) + 0.1, p.z);
          if (a.state === 'march' && a.route) {
            const d = clamp((now - a.departDay) * a.speed, 0.1, a.route.dist);
            const q = routePos(a.route, d);
            a.mesh.rotation.y = Math.atan2(q.tx, q.tz);
          } else if (a.face) {
            a.mesh.rotation.y = Math.atan2(a.face.x - p.x, a.face.z - p.z);
          }
          a.mesh.scale.setScalar(clamp(CAM.radius / 300, 1.6, 5));
          if (a.mesh.userData.camp) a.mesh.userData.camp.visible = a.state === 'siege';
        }
      }
      function isHostileTo(a, s) {
        const war = W.pol.war;
        if (!war) return false;
        const rebelHeld = s.owner >= 0 && war.rebels.indexOf(s.owner) >= 0;
        return a.side === 'crown' ? rebelHeld : !rebelHeld;
      }
      function retarget(a, day) {
        let best = null, bd = 1e18;
        const fi = W.settlements.indexOf(a.target);
        W.settlements.forEach((s, si) => {
          if (!isHostileTo(a, s)) return;
          const rt = fi >= 0 ? W.routes.get(fi + '>' + si) : null;
          const d = rt ? rt.dist : dist2d(a.pos.x, a.pos.z, s.x, s.z) * 1.4;
          if (d < bd) { bd = d; best = { s, rt }; }
        });
        if (best) {
          a.from = a.target || a.from;
          a.target = best.s;
          a.route = best.rt || makeStraightRoute(a.pos, best.s);
          a.departDay = day;
          a.state = 'march';
        } else a.state = 'hold';
      }
      function retreatHome(a, day) {
        const home = a.hi >= 0 ? W.houses[a.hi].seat : W.settlements[0];
        a.from = null; a.target = home;
        a.route = makeStraightRoute(a.pos, home);
        a.departDay = day;
        a.state = 'march';
        a.retreating = true;
      }
      function addCairn(x, z, name, day) {
        W.cairns.push({ x, z, name, day });
        const gb = GB();
        const grey = hexRGB(0x8a8276);
        gbCone(gb, 0, 0, 0, 1.5, 1.6, 7, grey);
        gbBlobOct(gb, 0.9, 0.35, 0.4, 0.7, 0.45, 0.6, shade(grey, 0.8), shade(grey, 1.05), [0, 0, 0], [0, 0, 0], 0.5);
        const m = new THREE.Mesh(gbToGeometry(gb), MAT.world);
        m.position.set(x, hAt(x, z) - 0.1, z);
        m.castShadow = true;
        scene.add(m);
      }
      function resolveBattle(a, b, day) {
        const R = W.rng.hist;
        const valor = cid => { const n = notable(cid); return n ? (n.traits.indexOf('bold') >= 0 ? 1.18 : n.traits.indexOf('craven') >= 0 ? 0.85 : 1) : 1; };
        const storm = W.weather && (W.weather.state === 'storm' || W.weather.state === 'rain') ? 0.92 : 1;
        const pa = a.strength * (0.7 + a.morale) * valor(a.commander) * rr(R, 0.85, 1.15) * storm;
        const pb = b.strength * (0.7 + b.morale) * valor(b.commander) * rr(R, 0.85, 1.15);
        const win = pa >= pb ? a : b, lose = pa >= pb ? b : a;
        const ratio = Math.max(pa, pb) / Math.max(1, Math.min(pa, pb));
        // the hosts draw up in facing lines, and the dust rises between them
        const mx = (a.pos.x + b.pos.x) / 2, mz = (a.pos.z + b.pos.z) / 2;
        let axd = a.pos.x - b.pos.x, azd = a.pos.z - b.pos.z;
        const al2 = Math.hypot(axd, azd) || 1; axd /= al2; azd /= al2;
        a.pos = { x: mx + axd * 22, z: mz + azd * 22 }; a.face = { x: mx, z: mz };
        b.pos = { x: mx - axd * 22, z: mz - azd * 22 }; b.face = { x: mx, z: mz };
        const loseCas = Math.round(lose.strength * rr(R, 0.3, 0.45));
        const winCas = Math.round(win.strength * rr(R, 0.12, 0.2));
        if (loseCas + winCas > 300 && W.battlefields) W.battlefields.push({ x: mx, z: mz, day });
        lose.strength -= loseCas; win.strength -= winCas;
        lose.morale = Math.max(0.2, lose.morale - 0.3);
        win.morale = Math.min(1.2, win.morale + 0.1);
        let site = 'the fords', bd = 1e18;
        W.settlements.forEach(s => { const d = dist2d(a.pos.x, a.pos.z, s.x, s.z); if (d < bd) { bd = d; site = s.name; } });
        const wn = win.side === 'crown' ? 'the Crown' : houseName(win.hi);
        const ln = lose.side === 'crown' ? 'the Crown' : houseName(lose.hi);
        chron('war', T.battle(wn, ln, site, loseCas + winCas), mx, mz);
        addCairn(mx + rr(R, -8, 8), mz + rr(R, -8, 8), 'the battle of ' + site, day);
        battleDust(mx, mz, day);
        W.pol.war.score += win.side === 'crown' ? 22 : -22;
        const lc = notable(lose.commander);
        if (lc && chance(R, 0.12)) {
          chron('war', T.cmdrFell(lc, site), a.pos.x, a.pos.z);
          killNotable(lc, 'in battle near ' + site, day, win.commander);
          if (lose.hi >= 0 && win.hi >= 0) addGrudge(lose.hi, win.hi);
        }
        const wc = notable(win.commander);
        if (wc && !wc.epithet && ratio > 1.5 && chance(R, 0.5)) {
          wc.epithet = 'the ' + pick(R, ['Ironhand', 'Unbowed', 'Swift', 'Grim', 'Lionheart', 'Farsighted', 'Bold']);
          chron('war', T.epithet(wc), a.pos.x, a.pos.z);
        }
        if (lose.strength < 80) disbandArmy(lose);
        else {
          lose.state = 'fight'; lose.pausedAt = day; lose.holdUntil = day + 2; lose.routed = true;
        }
        win.state = 'fight';
        win.pausedAt = day;
        win.holdUntil = day + 2;
      }
      function warDaily(day) {
        const war = W.pol.war;
        if (!war) return;
        const R = W.rng.hist;
        for (const a of W.armies) {
          if (a.state !== 'march' || a.retreating || a.progress || a.patrol) continue;
          const pa = armyPos(a, day);
          for (const b of W.armies) {
            if (b === a || b.side === a.side || b.state === 'fight' || b.retreating || b.progress || b.patrol) continue;
            const pb = armyPos(b, day);
            if (dist2d(pa.x, pa.z, pb.x, pb.z) < 180) { resolveBattle(a, b, day); break; }
          }
        }
        for (const a of W.armies.slice()) {
          if (W.armies.indexOf(a) < 0 || a.progress || a.patrol) continue;
          if (a.state === 'march' && a.route && (day - a.departDay) * a.speed >= a.route.dist) {
            if (a.retreating) { a.retreating = false; a.morale = Math.min(1, a.morale + 0.2); retarget(a, day); continue; }
            const t = a.target;
            if (t && isHostileTo(a, t)) {
              a.state = 'siege';
              a.holdUntil = day + (t.wall ? ri(R, 26, 48) : ri(R, 6, 14));
              // the host camps outside the walls, on the road it came by
              const prev = a.route ? routePos(a.route, Math.max(0, a.route.dist - 60)) : a.pos;
              let dx = prev.x - t.x, dz = prev.z - t.z;
              const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
              a.pos = { x: t.x + dx * (t.R + 30), z: t.z + dz * (t.R + 30) };
              a.face = { x: t.x, z: t.z };
              if (t.historyTags) t.historyTags.besieged += 1;
              chron('war', T.siege(t, a.side === 'crown' ? 'the Crown' : houseName(a.hi)), t.x, t.z);
            } else retarget(a, day);
          } else if (a.state === 'siege' && day >= a.holdUntil) {
            const t = a.target;
            if (!isHostileTo(a, t)) { retarget(a, day); continue; }
            const sack = chance(R, 0.3);
            t.owner = a.side === 'crown' ? -1 : a.hi;
            if (sack) {
              t.prosperity = Math.max(0.1, t.prosperity - 0.18);
              t.unrest = Math.min(100, t.unrest + 25);
              removeBuildings(t, ri(R, 5, 10));
            }
            updateTerritoryDisc(t);
            chron('war', T.captured(t, a.side === 'crown' ? 'the Crown' : houseName(a.hi), sack), t.x, t.z);
            W.pol.war.score += (a.side === 'crown' ? 18 : -18) * (t.kind === 'capital' ? 3.3 : 1);
            housesDirty();
            retarget(a, day);
          } else if (a.state === 'fight' && day >= a.holdUntil) {
            a.face = null;
            if (a.routed) { a.routed = false; retreatHome(a, day); }
            else { a.departDay += (day - a.pausedAt); a.state = 'march'; }
          }
        }
        const rebelsAlive = W.armies.some(a => a.side === 'rebel');
        const crownAlive = W.armies.some(a => a.side === 'crown');
        if (war.score >= 100 || !rebelsAlive) endWar('crown');
        else if (war.score <= -100 || !crownAlive) endWar('rebel');
        else if (day - war.start > 1100) endWar('exhaust');
      }
      function maybeWar(day, spark, threshold) {
        if (W.pol.war || day < W.pol.peaceUntil) return;
        const thr = threshold || 38;
        const mightFloor = Math.min(220, Math.max(50, W.realmPop * 0.025));
        const rebels = [];
        W.houses.forEach((h, i) => { if (!h.exiled && h.loyalty < thr && mightOf(i) > mightFloor) rebels.push(i); });
        if (!rebels.length) return;
        startWar(rebels, spark, day);
      }
      function startWar(rebels, spark, day) {
        const loyal = [];
        W.houses.forEach((h, i) => { if (!h.exiled && rebels.indexOf(i) < 0 && h.loyalty > 55) loyal.push(i); });
        W.pol.war = { rebels, loyal, score: 0, start: day };
        chron('war', T.warDeclared(rebels, spark), W.settlements[0].x, W.settlements[0].z);
        const cap = W.settlements[0];
        rebels.forEach(hi => spawnArmy(hi, 'rebel', W.houses[hi].seat, cap, day));
        spawnArmy(-1, 'crown', cap, W.houses[rebels[0]].seat, day);
        loyal.slice(0, 2).forEach(hi => spawnArmy(hi, 'crown', W.houses[hi].seat, W.houses[rebels[0]].seat, day));
        setTerritory(true);   // the war map unrolls itself
        updateWarStrip();
        housesDirty();
        if (typeof logEvent === 'function') logEvent('war_start', rebels.map(hi => W.houses[hi].head), rebels.concat([-1]), [], spark);
      }
      function endWar(outcome) {
        if (typeof logEvent === 'function') logEvent('war_end', [], [], [], outcome);
        const war = W.pol.war;
        if (!war) return;
        const day = W.dayTicked, R = W.rng.hist;
        W.armies.slice().forEach(a => disbandArmy(a, a.hi >= 0 ? W.houses[a.hi].seat : W.settlements[0]));
        if (outcome === 'rebel') {
          const lead = war.rebels[0];
          let usurper = notable(W.houses[lead].head);
          if (!usurper || !usurper.alive)
            usurper = W.notables.find(n => n.alive && n.house === lead && n.age >= 16) || usurper;
          if (!usurper || !usurper.alive) { // a headless rising gutters out
            chron('war', T.peaceExhaust(), null, null);
            W.pol.war = null; W.pol.peaceUntil = day + 260;
            return;
          }
          const old = notable(W.pol.monarch);
          if (old && old.alive) old.alive = false;
          W.notables.forEach(n => { if (n.house === -1 && n.alive && n.age >= 16) n.alive = chance(R, 0.35); });
          usurper.house = -1;
          W.notables.forEach(x => { if (x.alive && x.house === lead && (x.parent === usurper.id || x.spouse === usurper.id)) x.house = -1; });
          W.houses[lead].exiled = true;
          W.houses[lead].ascended = true;   // the rebels won a crown, not an exile
          W.settlements.forEach(s => { if (s.owner === lead) { s.owner = -1; updateTerritoryDisc(s); } });
          W.crownSigil = {
            colA: W.houses[lead].colA, colB: W.houses[lead].colB, charge: W.houses[lead].charge,
            canvas: W.houses[lead].canvas, url: W.houses[lead].url
          };
          crownNotable(usurper, day);
          chron('war', T.peaceRebelWin(usurper), W.settlements[0].x, W.settlements[0].z);
          W.pol.legitimacy = 45;
          W.houses.forEach(h => { if (!h.exiled) h.loyalty = clamp(h.loyalty + 10, 0, 100); });
        } else if (outcome === 'crown') {
          const lead = war.rebels[0];
          W.houses[lead].exiled = true;
          W.notables.forEach(n => { if (n.house === lead && n.alive) n.alive = chance(R, 0.5); });
          W.settlements.forEach(s => { if (war.rebels.indexOf(s.owner) >= 0) { s.owner = -1; updateTerritoryDisc(s); } });
          chron('war', T.peaceCrownWin(lead), W.settlements[0].x, W.settlements[0].z);
          W.pol.legitimacy = clamp(W.pol.legitimacy + 12, 0, 95);
          W.houses.forEach(h => { if (!h.exiled) h.loyalty = clamp(h.loyalty + 6, 0, 100); });
        } else {
          chron('war', T.peaceExhaust(), null, null);
          war.rebels.forEach(hi => { if (!W.houses[hi].exiled) W.houses[hi].loyalty = 46; });
          W.pol.legitimacy = clamp(W.pol.legitimacy - 6, 0, 100);
        }
        W.pol.war = null;
        W.pol.peaceUntil = day + 260;
        updateWarStrip();
        housesDirty();
      }
      function arrangeMarriage(manual) {
        const R = W.rng.hist;
        const singles = W.notables.filter(n => n.alive && !n.spouse && n.age >= 16 && n.age <= 40 && n.house !== -2);
        const royals = singles.filter(n => n.house === -1 && n.id !== W.pol.monarch);
        let hi = -1, lo = 101;
        W.houses.forEach((h, i) => { if (!h.exiled && h.loyalty < lo) { lo = h.loyalty; hi = i; } });
        if (hi >= 0 && royals.length) {
          const royal = royals[0];
          const match = singles.find(n => n.house === hi && n.sex !== royal.sex);
          if (match) {
            royal.spouse = match.id; match.spouse = royal.id;
            W.houses[hi].loyalty = clamp(W.houses[hi].loyalty + 16, 0, 100);
            W.houses[hi].bond = true;
            W.pol.legitimacy = clamp(W.pol.legitimacy + 3, 0, 100);
            chron('crown', T.wed(royal, match), W.settlements[0].x, W.settlements[0].z);
            if (typeof logEvent === 'function') logEvent('marriage', [royal.id, match.id], (royal.house >= 0 && match.house >= 0 && royal.house !== match.house) ? [royal.house, match.house] : [], [], '');
            housesDirty();
            return true;
          }
        }
        // marry off remaining singles — cross-house preferred, kin avoided
        let made = false;
        for (let k = 0; k < 3; k++) {
          const pool = W.notables.filter(n => n.alive && !n.spouse && n.age >= 16 && n.age <= 40 && n.house !== -2);
          const a = pool.length ? pick(R, pool) : null;
          if (!a) break;
          const b = pool.find(n => n !== a && n.sex !== a.sex && n.house !== a.house) ||
            pool.find(n => n !== a && n.sex !== a.sex && (n.parent === null || n.parent !== a.parent) && n.parent !== a.id && a.parent !== n.id);
          if (!b) break;
          a.spouse = b.id; b.spouse = a.id;
          if (manual || chance(R, 0.4)) chron('crown', T.wed(a, b), null, null);
          if (typeof logEvent === 'function') logEvent('marriage', [a.id, b.id], (a.house >= 0 && b.house >= 0 && a.house !== b.house) ? [a.house, b.house] : [], [], '');
          made = true;
        }
        return made;
      }
      function raiseHouse(day) {
        if (W.houses.filter(h => !h.exiled).length >= 4) return;
        const R = W.rng.hist;
        const cand = W.settlements.filter((s, i) => i > 0 && s.owner === -1 && s.pop > 120);
        if (!cand.length) return;
        const seat = cand.sort((a, b) => b.pop - a.pop)[0];
        const beasts = ['Wolf', 'Stag', 'Raven', 'Boar', 'Heron', 'Falcon', 'Bear', 'Ox'];
        const sufs = ['mark', 'holt', 'gard', 'mere', 'fell', 'wood'];
        let hn, g2 = 0;
        do { hn = pick(R, beasts) + pick(R, sufs); } while (W.houses.some(h => h.name === hn) && g2++ < 30);
        const sig = makeSigil(R);
        const h = {
          name: hn, colA: sig.colA, colB: sig.colB, charge: sig.charge, canvas: sig.canvas, url: sig.url,
          seat, loyalty: rr(R, 60, 75), grudges: {}, exiled: false, head: null
        };
        const hi = W.houses.length;
        W.houses.push(h);
        seat.owner = hi;
        W.settlements.forEach(s => {
          if (s.owner === -1 && s !== W.settlements[0] && dist2d(s.x, s.z, seat.x, seat.z) < 900) {
            s.owner = hi; updateTerritoryDisc(s);
          }
        });
        updateTerritoryDisc(seat);
        const head = makeNotable({ house: hi, age: rr(R, 28, 45), role: 'head', rng: R });
        h.head = head.id;
        const sp = makeNotable({ house: hi, sex: head.sex === 'm' ? 'f' : 'm', age: head.age + rr(R, -5, 4), spouse: head.id, rng: R });
        head.spouse = sp.id;
        chron('crown', 'Hoàng gia đã đưa Gia tộc ' + hn + ' vào hàng ngũ các đại gia tộc, ban cho họ vùng ' + seat.name + ' làm nơi đóng đô.', seat.x, seat.z);
        housesDirty();
      }
      function tickPolitics(day) {
        const R = W.rng.hist;
        if (day % 360 === 130) raiseHouse(day);
        for (const n of W.notables) {
          if (!n.alive) continue;
          n.age += 1 / 360;
          let q = n.age < 16 ? 0.012 : n.age < 50 ? 0.007 : 0.007 + (n.age - 50) * 0.0022;
          if (n.traits.indexOf('sickly') >= 0) q *= 1.7;
          if (chance(R, q / 360)) killNotable(n, pick(R, ['of a fever', 'of the flux', 'quietly, in sleep', 'of a fall from horseback', 'of a winter chill']), day);
        }
        if (day % 5 === 0) {
          const living = W.notables.filter(x => x.alive).length;
          for (const n of W.notables) {
            if (!n.alive || n.sex !== 'f' || !n.spouse || n.age < 16 || n.age > 42) continue;
            const sp = notable(n.spouse);
            if (!sp || !sp.alive) continue;
            let p = 0.5 / 72 * W.rates.birth * W.rates.fertility;
            if (n.traits.indexOf('fertile') >= 0 || sp.traits.indexOf('fertile') >= 0) p *= 1.5;
            if (living > 130) p = 0;
            if (chance(R, p)) {
              const house = (n.house === -1 || sp.house === -1) ? -1 : Math.max(n.house, sp.house);
              const father = sp.sex === 'm' ? sp : n;
              const kid = makeNotable({ house, age: 0, parent: father.id, rng: R });
              const headKid = house === -1 || (house >= 0 && W.houses[house] && W.houses[house].head === father.id);
              if (headKid) chron('crown', T.born(kid, father), null, null);
              if (chance(R, 0.02)) killNotable(n, 'in childbed', day);
            }
          }
        }
        if (day % 360 === 75) arrangeMarriage(false);
        // cadet branches claim empty seats; a headless realm finds a head
        if (day % 90 === 17) {
          W.houses.forEach((h, hi) => {
            if (h.exiled) return;
            if (!W.notables.some(n => n.alive && n.house === hi)) {
              const cadet = makeNotable({ house: hi, age: rr(R, 24, 40), role: 'head', rng: R });
              h.head = cadet.id;
              chron('crown', 'Một người họ hàng của Gia tộc ' + h.name + ', sống ẩn dật ở nông thôn từ lâu, đã đến tiếp quản ngai vị trống tại ' + h.seat.name + '.', h.seat.x, h.seat.z);
              housesDirty();
            }
          });
          const m = notable(W.pol.monarch);
          if (!m || !m.alive) succession(day, '');
        }
        const mon = notable(W.pol.monarch);
        const cruel = mon && mon.traits.indexOf('cruel') >= 0;
        const just = mon && mon.traits.indexOf('just') >= 0;
        W.houses.forEach(h => {
          if (h.exiled) return;
          let d = (W.pol.legitimacy - 50) * 0.0009 - (W.rates.tax - 0.12) * 0.6 + (just ? 0.006 : 0) - (cruel ? 0.012 : 0) + rr(R, -0.02 * W.rates.aggression, 0.02);
          if (W.pol.regency) d -= 0.008;
          if (h.bond) d += 0.008;
          // a house feels its own country's pain before the crown's
          if (h.seat) { if (h.seat.unrest > 50) d -= 0.02; if (h.seat.hunger > 0.3) d -= 0.014; }
          // every house has a temperament: loyalty settles toward what the house is,
          // not what the crown wishes — the ambitious rest low, the placid rest high
          if (h.amb === undefined) h.amb = rr(R, 0.4, 1.4);
          const rest = 62 - 20 * h.amb * W.rates.aggression;
          d += (rest - h.loyalty) * 0.0009;
          h.loyalty = clamp(h.loyalty + d, 2, 98);
        });
        W.pol.legitimacy = clamp(W.pol.legitimacy + (50 - W.pol.legitimacy) * 0.0006, 0, 100);
        if (W.pol.regency) {
          const heir = notable(W.pol.regency.heir);
          if (heir && heir.alive && heir.age >= 16) crownNotable(heir, day);
          else if (!heir || !heir.alive) succession(day, '');
        }
        if (day % 10 === 3) {
          W.settlements.forEach(s => {
            if (s.unrest > 80 && chance(R, 0.3)) {
              s.unrest -= 30;
              s.prosperity = Math.max(0.1, s.prosperity - 0.05);
              chron('fate', T.riot(s), s.x, s.z);
            }
          });
        }
        if (!W.pol.war && day % 15 === 7) {
          const avgH = W.settlements.reduce((a2, s) => a2 + s.hunger, 0) / W.settlements.length;
          if (avgH > 0.3 && chance(R, 0.3 * W.rates.aggression)) maybeWar(day, 'famine gnaws at fealty');
          else if (W.rates.tax >= 0.24 && chance(R, 0.25 * W.rates.aggression)) maybeWar(day, 'the crown’s taxes bite too deep');
        }
        // grudges accumulate in peacetime — small insults, remembered loudly
        if (!W.pol.war && day % 120 === 63) {
          const cand = W.houses.filter(x => !x.exiled);
          const h = cand.length ? pick(R, cand) : null;
          if (h && chance(R, 0.18 * W.rates.aggression)) {
            h.loyalty = clamp(h.loyalty - rr(R, 6, 14), 2, 98);
            chron('crown', pick(R, [
              'The crown’s foresters hanged two of House ' + h.name + '’s men for poaching. House ' + h.name + ' remembers.',
              'At the feast the crown’s champion unhorsed the heir of House ' + h.name + ', and laughed. The laugh was the mistake.',
              'The levies of House ' + h.name + ' were called to mend the king’s roads, and never paid.',
              'A border stone on the ' + h.seat.name + ' marches was moved in the night. Both sides deny it. Both sides moved it.',
              'A grant of mill-rights that House ' + h.name + ' calls ancient was ruled void by the crown’s clerks.'
            ]), h.seat.x, h.seat.z, 4);
            housesDirty();
          }
        }
        // ambition needs no famine: once a year a strong, cool-hearted house weighs its chances
        if (!W.pol.war && day % 360 === 201 && day > W.pol.peaceUntil) {
          const mightFloor = Math.min(260, Math.max(60, W.realmPop * 0.03));
          for (let hi2 = 0; hi2 < W.houses.length; hi2++) {
            const h = W.houses[hi2];
            if (h.exiled || h.loyalty >= 58 || mightOf(hi2) < mightFloor) continue;
            if (chance(R, (0.05 + (58 - h.loyalty) * 0.0035) * W.rates.aggression)) {
              maybeWar(day, pick(R, [
                'an old grudge over the ' + h.seat.name + ' marches',
                'a slight House ' + h.name + ' has kept warm for years',
                'a quarrel begun, as ever, over hunting rights',
                'the crown’s justice ruled against House ' + h.name + ', and the ruling was not taken quietly'
              ]), 58);
              break;
            }
          }
        }
        warDaily(day);
      }
      function actAssassinate() {
        const mon = notable(W.pol.monarch);
        if (!mon || !mon.alive) return;
        chron('crown', T.assassinated(mon), W.settlements[0].x, W.settlements[0].z);
        W.pol.legitimacy = clamp(W.pol.legitimacy - 12, 0, 100);
        W.houses.forEach(h => { if (!h.exiled) h.loyalty = clamp(h.loyalty - 6, 0, 100); });
        mon.alive = false;
        succession(W.dayTicked, 'by a blade in the dark');
        maybeWar(W.dayTicked, 'the murder of the monarch', 44);
      }
      function actContest() {
        chron('crown', 'Thư thỉnh nguyện của kẻ đòi ngai vàng được đọc ở mọi khu chợ: quyền kế vị đang bị tranh giành.', null, null);
        W.houses.forEach(h => { if (!h.exiled) h.loyalty = clamp(h.loyalty - 12, 0, 100); });
        maybeWar(W.dayTicked, 'a contested succession', 48);
        housesDirty();
      }

      /* ---------- the fates: weather, fire, plague, bandits, quakes, omens, dragon ---------- */
      function fateMult(day) { return (W.rates.myth === 2 && W.cometYear === Math.floor(day / 360)) ? 1.7 : 1; }
      function avgUnrest() { return W.settlements.reduce((a, s) => a + s.unrest, 0) / Math.max(1, W.settlements.length); }
      function bumpUnrest(n) { W.settlements.forEach(s => { s.unrest = Math.min(100, s.unrest + n); }); }

      // --- weather ---
      function tickWeather(day) {
        const R = W.rng.hist, wt = W.weather;
        const season = Math.floor((day % 360) / 90);
        if (day >= wt.until) {
          const roll = R();
          let st;
          if (season === 3) st = roll < 0.32 ? 'snow' : roll < 0.55 ? 'overcast' : roll < 0.64 ? 'storm' : 'clear';
          else if (season === 0) st = roll < 0.28 ? 'rain' : roll < 0.48 ? 'overcast' : roll < 0.56 ? 'storm' : 'clear';
          else if (season === 1) st = roll < 0.13 ? 'rain' : roll < 0.28 ? 'overcast' : roll < 0.36 ? 'storm' : 'clear';
          else st = roll < 0.25 ? 'rain' : roll < 0.48 ? 'overcast' : roll < 0.57 ? 'storm' : 'clear';
          if (W.drought && (st === 'rain' || st === 'storm') && chance(R, 0.7)) st = 'clear';
          wt.state = st;
          wt.until = day + ri(R, 2, 6);
          wt.wind = rr(R, 0, 6.28);
        }
        if (wt.state === 'snow') W.snowpack = Math.min(60, W.snowpack + 1);
        if (season === 0) {
          const melt = Math.min(W.snowpack, 1.2);
          W.snowpack = Math.max(0, W.snowpack - melt);
          W.floodMeter = Math.max(0, W.floodMeter + melt * 0.5 + ((wt.state === 'rain' || wt.state === 'storm') ? 1.5 : 0) - 0.8);
          if (W.floodMeter > 26 && day > W.lastFlood + 400) startFlood(day);
        } else W.floodMeter = Math.max(0, W.floodMeter - 1);
        if (season === 1 && !W.drought && day > (W.lastDrought || 0) + 1400 &&
          chance(R, 0.0006 * W.rates.disaster * fateMult(day))) startDrought(day);
        if (W.drought && day > W.drought) {
          W.drought = null;
          chron('fate', 'Hạn hán đã qua đi; mưa tuôn suốt đêm, và con người đứng dưới mưa cười vang.', W.settlements[0].x, W.settlements[0].z, 5);
        }
        if (wt.state === 'storm' && chance(R, 0.02 * W.rates.disaster * fateMult(day))) {
          const s = pick(R, W.settlements);
          if (s && s.buildings.length > 12) igniteFire(s, 'a lightning-strike', day);
        }
        if (W.floodF > 0) {
          W.floodF = Math.max(0, W.floodF - 0.05);
          W.riverDirty = true;
        }
        if (chance(R, 0.00012 * W.rates.disaster * fateMult(day))) earthquake(day, rr(R, -2300, 2300), rr(R, -2300, 2300));
      }
      function startDrought(day) {
        W.drought = day + ri(W.rng.hist, 50, 90);
        W.lastDrought = day;
        chron('fate', 'Hạn hán. Nước giếng cạn kiệt và những cánh đồng nứt nẻ; các tu sĩ bận rộn cầu nguyện còn thợ xay thì rầu rĩ.', W.settlements[0].x, W.settlements[0].z, 7);
      }
      function startFlood(day) {
        W.lastFlood = day; W.floodMeter = 0; W.floodF = 1; W.riverDirty = true;
        const rp = W.rivers[0] ? W.rivers[0].pts[(W.rivers[0].pts.length * 0.6) | 0] : W.settlements[0];
        chron('fate', 'Con sông đã vỡ bờ; nước màu bùn dâng ngập những con hẻm ven sông và những cây cầu oằn mình rên rỉ.', rp.x, rp.z, 7);
        W.settlements.forEach(s => {
          const gi = idx(Math.round(worldToGrid(s.x)), Math.round(worldToGrid(s.z)));
          if (W.distWater[gi] * CELL < 130) {
            const n = removeBuildings(s, ri(W.rng.hist, 2, 5));
            s.prosperity = Math.max(0.1, s.prosperity - 0.06);
            s.unrest = Math.min(100, s.unrest + 8);
          }
        });
      }

      // --- fire ---
      let FLAME_GEO = null;
      function igniteFire(s, cause, day, atB) {
        const R = W.rng.hist;
        const b = atB || pick(R, s.buildings);
        if (!b) return;
        if (!s.fire) s.fire = { burning: [] };
        if (s.fire.burning.indexOf(b) >= 0) return;
        b.burn = 0;
        s.fire.burning.push(b);
        if (!s.memory) s.memory = []; s.memory.push('fire_' + day);
        s.fear = (s.fear || 0) + 15;
        if (s.historyTags) s.historyTags.fire += 5;
        fireFxFor(s, b);
        if (!s.fireChron) {
          s.fireChron = true;
          chron('fate', pick(R, [
            'Fire in ' + s.name + ' — ' + cause + ' — and the wind deciding whose roofs go with it.',
            'A great blaze consumes ' + s.name + '! The sky is choked with smoke from ' + cause + '.',
            'The red cock crows in ' + s.name + '. From ' + cause + ', the flames leap from roof to roof.'
          ]), s.x, s.z, 8);
        }
        if (typeof logEvent === 'function') logEvent('fire', [], [], [s.id], cause);
      }
      function fireFxFor(s, b) {
        if (!scene) return;
        if (W.fx.filter(f => f.type === 'fire').length > 14) return;
        if (!FLAME_GEO) { FLAME_GEO = new THREE.ConeGeometry(2.8, 7, 6); FLAME_GEO.userData.keep = true; }
        const fm = new THREE.MeshBasicMaterial({ color: 0xff8c30, transparent: true, opacity: 0.9, depthWrite: false });
        const fl = new THREE.Mesh(FLAME_GEO, fm);
        const y = hAt(b.x, b.z);
        fl.position.set(b.x, y + 9.5, b.z);
        fl.renderOrder = 8;
        scene.add(fl);
        const sm = new THREE.MeshBasicMaterial({ color: 0x3a3632, transparent: true, opacity: 0.4, depthWrite: false });
        const gb = GB();
        gbBlobOct(gb, 0, 0, 0, 2.4, 1.8, 2.4, [0.2, 0.19, 0.18], [0.34, 0.33, 0.31], [0, 0, 0], [0, 0, 0], 0.4);
        const sk = new THREE.Mesh(gbToGeometry(gb), sm);
        sk.position.set(b.x, y + 10, b.z);
        sk.renderOrder = 8;
        scene.add(sk);
        W.fx.push({ type: 'fire', b, s, mesh: fl, mat: fm, smoke: sk, smat: sm, phase: rr(W.rng.hist, 0, 6), baseY: y });
      }
      function tickFires(day) {
        const R = W.rng.hist, wt = W.weather;
        W.settlements.forEach(s => {
          if (!s.fire) return;
          const dry = (W.drought ? 1.8 : 1) * ((wt.state === 'rain' || wt.state === 'storm') ? 0.3 : wt.state === 'snow' ? 0.25 : 1);
          const still = [];
          for (const b of s.fire.burning.slice()) {
            b.burn = (b.burn || 0) + 1;
            // spread to neighbors, downwind for preference
            for (const o of s.buildings) {
              if (o.burn !== undefined || o === b) continue;
              const d = dist2d(b.x, b.z, o.x, o.z);
              if (d > 20) continue;
              let p = 0.2 * dry * (1 - d / 22);
              p *= 1 + Math.cos(Math.atan2(o.x - b.x, o.z - b.z) - wt.wind) * 0.5;
              if (chance(R, clamp(p, 0, 0.8))) {
                o.burn = 0;
                s.fire.burning.push(o);
                fireFxFor(s, o);
              }
            }
            if (b.burn >= 6) {
              const at = s.buildings.indexOf(b);
              if (at >= 0) s.buildings.splice(at, 1);
              delete b.burn;
              s.ruins.push({ x: b.x, z: b.z, ry: b.ry, day });
              s.fire.burning.splice(s.fire.burning.indexOf(b), 1);
              W.rebuildQueue.add(s);
            }
          }
          if (!s.fire.burning.length) {
            const lost = s.ruins.filter(r2 => day - r2.day < 5).length;
            chron('fate', pick(W.rng.hist, [
              'The fire in ' + s.name + ' has burnt out; ' + lost + ' roofs are ash. Rebuilding waits on better days.',
              'Only embers and sorrow remain in ' + s.name + '. ' + lost + ' buildings lie in ruins.',
              s.name + ' is finally quiet. The fires took ' + lost + ' roofs, leaving a black scar on the realm.'
            ]), s.x, s.z);
            s.fire = null; s.fireChron = false;
            s.prosperity = Math.max(0.08, s.prosperity - 0.018 * lost);
            s.unrest = Math.min(100, s.unrest + lost * 1.3);
          }
        });
      }

      // --- plague ---
      function infect(s, day, how) {
        if (s.inf > 0.01) return;
        if (s.sus !== undefined && s.sus < 0.45) return;   // the town remembers this sickness
        s.inf = 0.03;
        s.plagueFlag = true;
        if (!s.memory) s.memory = []; s.memory.push('plague_' + day);
        s.fear = (s.fear || 0) + 20;
        if (s.historyTags) s.historyTags.plague += 5;
        chron('fate', pick(W.rng.hist, [
          'Plague in ' + s.name + '. ' + (how || 'It came in with the caravans') + '; the pyres are lit and the gates are watched.',
          'A black sickness has fallen upon ' + s.name + '. ' + (how || 'It came in with the caravans') + ' and now death walks the lanes openly.',
          'The bells of ' + s.name + ' toll without ceasing. The pestilence is among them.'
        ]), s.x, s.z, 7);
        if (typeof logEvent === 'function') logEvent('plague', [], [], [s.id], how);
      }
      function tickPlague(day) {
        const R = W.rng.hist;
        W.settlements.forEach(s => {
          if (s.sus === undefined) s.sus = 1;
          // the fire needs fuel: waves burn through the susceptible and gutter out
          if (s.inf > 0) {
            const catching = s.inf * s.sus * 0.11 * W.rates.plagueV;
            s.sus = Math.max(0, s.sus - catching);
            s.inf = clamp01(s.inf + catching - s.inf * 0.045);
            const dead = s.pop * s.inf * 0.0012 * W.rates.plagueL;
            s.pop = Math.max(20, s.pop - dead);
            s.plagueDead = (s.plagueDead || 0) + dead;
            s.unrest = Math.min(100, s.unrest + s.inf * 0.5);
            if (s.inf < 0.012) {
              s.inf = 0;
              if (s.plagueFlag) {
                s.plagueFlag = false;
                chron('fate', 'Bệnh dịch tại ' + s.name + ' đã qua đi; ' + fmt(Math.round(s.plagueDead)) + ' người đã được chôn cất. Tiếng chuông giờ đã có thể nghỉ ngơi.', s.x, s.z, 6);
                s.plagueDead = 0;
              }
            }
          } else {
            s.sus = Math.min(1, s.sus + 0.0008);   // immunity fades over years
          }
        });
        if (chance(R, 0.00035 * W.rates.disaster * W.rates.plagueV * fateMult(day))) {
          infect(pick(R, W.settlements), day, 'It began with the rats in the grain');
        }
      }

      // --- bandits ---
      function campMesh() {
        const gb = GB();
        const dk = hexRGB(0x4a4036);
        gbGableRoof(gb, -1.6, 0, 0, 2.2, 2.8, 1.6, dk, shade(dk, 0.85), 0.1);
        gbGableRoof(gb, 1.8, 0, 1.2, 2.0, 2.5, 1.4, shade(dk, 1.1), dk, 0.1);
        gbBox(gb, 0.3, 0, -1.6, 0.9, 0.4, 0.9, hexRGB(0x2d2620), hexRGB(0xc96a2a));
        const m = new THREE.Mesh(gbToGeometry(gb), MAT.world);
        m.castShadow = true;
        return m;
      }
      function spawnBanditCamp(day, at) {
        const R = W.rng.hist;
        let x, z, ok = false;
        if (at) { x = at.x; z = at.z; ok = true; }
        else for (let t = 0; t < 160 && !ok; t++) {
          // bandits camp where the wagons pass: in the woods, but near a road
          const rd = pick(R, W.roads);
          if (!rd || !rd.pts.length) break;
          const p = pick(R, rd.pts);
          const a = rr(R, 0, 6.28), off = rr(R, 120, 320);
          x = p.x + Math.cos(a) * off; z = p.z + Math.sin(a) * off;
          const gi = idx(Math.round(worldToGrid(clamp(x, -2900, 2900))), Math.round(worldToGrid(clamp(z, -2900, 2900))));
          if (W.B[gi] !== 2 && W.B[gi] !== 3) continue;
          if (W.waterMask[gi]) continue;
          let far = true;
          W.settlements.forEach(s => { if (dist2d(x, z, s.x, s.z) < 520) far = false; });
          if (far) ok = true;
        }
        if (!ok) return null;
        const camp = { x, z, strength: 60, ambushes: 0, day, mesh: campMesh(), patrol: null };
        camp.mesh.position.set(x, hAt(x, z), z);
        scene.add(camp.mesh);
        W.banditCamps.push(camp);
        chron('fate', 'Người ta kháo nhau về những kẻ vô chủ lập trại trong rừng sâu; đám phu xe giờ chỉ dám đi theo đoàn.', x, z, 5);
        return camp;
      }
      function removeCamp(camp) {
        scene.remove(camp.mesh);
        camp.mesh.geometry.dispose();
        const i = W.banditCamps.indexOf(camp);
        if (i >= 0) W.banditCamps.splice(i, 1);
      }
      function tickBandits(day) {
        const R = W.rng.hist, B = W.rates.bandit;
        if (W.banditCamps.length < 3) {
          const p = (0.0016 + (W.pol.war ? 0.004 : 0) + (avgUnrest() > 40 ? 0.003 : 0)) * B;
          if (chance(R, p)) spawnBanditCamp(day);
        }
        // ambushes on passing caravans
        for (const camp of W.banditCamps) {
          for (const a of W.agents) {
            if (a.kind !== 'caravan' || a.robbed) continue;
            const d = clamp((day - a.departDay) * a.speed, 0, a.route.dist);
            const p = routePos(a.route, d);
            if (dist2d(p.x, p.z, camp.x, camp.z) < 260 && chance(R, 0.10 * B)) {
              a.robbed = true;
              a.qty = Math.round(a.qty * 0.45);
              a.departDay += 0.5;
              camp.strength += 14;
              camp.ambushes++;
              battleDust(p.x, p.z, day);
              chron('fate', 'Một đoàn lữ hành chở ' + G_NAME[a.good] + ' rời khỏi ' + a.src.name + ' đã bị phục kích gần khu rừng; những người đánh xe quay về đầy máu và mất trắng tay.', p.x, p.z, 5);
              if (camp.strength > 150 && !W.banditKing) {
                const bk = makeNotable({ house: -2, age: rr(R, 26, 44), role: 'Bandit King', rng: R });
                bk.epithet = 'of the Greenwood';
                W.banditKing = bk.id;
                chron('fate', 'Khu rừng giờ đã có vua — người ta gọi hắn là ' + bk.given + ' ' + bk.epithet + ', và thường lén lút nâng ly chúc tụng hắn.', camp.x, camp.z, 6);
              }
            }
          }
          // crown response
          if (camp.ambushes >= 2 && !camp.patrol && W.treasury > 300) {
            W.treasury -= 150;
            const cap = W.settlements[0];
            const pa = {
              kind: 'army', hi: -1, side: 'crown', patrol: true, strength: 140, morale: 0.9,
              commander: null, from: cap, target: { x: camp.x, z: camp.z, name: 'the greenwood' },
              route: makeStraightRoute(cap, camp), departDay: day, speed: 260,
              state: 'march', holdUntil: 0, pos: { x: cap.x, z: cap.z }, camp,
              mesh: armyMesh(-1, 140)
            };
            pa.mesh.position.set(cap.x, hAt(cap.x, cap.z), cap.z);
            scene.add(pa.mesh);
            W.armies.push(pa);
            camp.patrol = pa;
            chron('crown', 'Hoàng gia đã treo thưởng cho đầu của những kẻ trong rừng, và cử lính đi thu thập nó.', cap.x, cap.z, 4);
          }
        }
        // patrols arriving
        for (const a of W.armies.slice()) {
          if (!a.patrol || a.state !== 'march') continue;
          if ((day - a.departDay) * a.speed >= a.route.dist) {
            const camp = a.camp;
            if (!camp || W.banditCamps.indexOf(camp) < 0) { disbandArmy(a, W.settlements[0]); continue; }
            const winP = clamp(0.75 * (a.strength / (camp.strength + 40)), 0.15, 0.9);
            battleDust(camp.x, camp.z, day);
            if (chance(R, winP)) {
              removeCamp(camp);
              chron('fate', 'Tiền thưởng đã được trao: khu trại trong rừng đã bị thiêu rụi, bọn đạo tặc bị phân tán hoặc treo cổ.', camp.x, camp.z, 5);
              if (W.banditKing) { const bk = notable(W.banditKing); if (bk && chance(R, 0.5)) { killNotable(bk, 'at a rope’s end', day); W.banditKing = null; } }
              disbandArmy(a, W.settlements[0]);
            } else {
              camp.strength += 30;
              camp.patrol = null;
              chron('fate', 'Lính của hoàng gia đã tiến vào rừng xanh truy lùng đám đạo tặc, nhưng số kẻ trở ra lại ít hơn số người đi vào.', camp.x, camp.z, 5);
              disbandArmy(a, W.settlements[0]);
            }
          }
        }
      }

      // --- earthquake ---
      function earthquake(day, x, z) {
        const R = W.rng.hist;
        const near = nearestSettlement(x, z).s;
        chron('fate', pick(R, [
          'The earth shook' + (near ? ' beneath ' + near.name : '') + '; walls cracked, and men remembered their prayers.',
          'A terrible tremor tore the ground' + (near ? ' near ' + near.name : '') + '. Even the stoutest stone seemed like water.',
          'The world roared and heaved' + (near ? ' around ' + near.name : '') + ', throwing men to their knees in terror.'
        ]), x, z, 8);
        W.settlements.forEach(s => {
          const d = dist2d(s.x, s.z, x, z);
          if (d > 900) return;
          const n = Math.round(s.buildings.length * rr(R, 0.02, 0.08) * (1 - d / 900));
          for (let i = 0; i < n; i++) {
            const b = pick(R, s.buildings);
            if (!b) break;
            s.buildings.splice(s.buildings.indexOf(b), 1);
            s.ruins.push({ x: b.x, z: b.z, ry: b.ry, day });
          }
          if (n > 0) W.rebuildQueue.add(s);
          if (chance(R, 0.3)) igniteFire(s, 'the earthquake', day);
          s.unrest = Math.min(100, s.unrest + 10);
        });
        CAM.shakeMag = 6; CAM.shakeUntil = performance.now() + 2600;
      }

      // --- omens & myth ---
      function sendComet(day) {
        W.comet = { startMs: performance.now(), dur: 40000 };
        ensureCometMesh();
        if (W.rates.myth === 2) W.cometYear = Math.floor(day / 360);
        chron('myth', pick(W.rng.hist, [
          'A comet crosses the heavens, trailing cold fire.',
          'A bearded star stands in the west and will not be talked away.',
          'A new light crawls among the fixed stars, dragging its hair behind it.'
        ]) + ' ' + (W.rates.myth === 2 ? 'The wise say the rolls of fate are doubled this year.' : 'Some will say, later, that it foretold everything.'), W.settlements[0].x, W.settlements[0].z, 9);
        bumpUnrest(3);
      }
      function tickProphecy(day) {
        if (day % 30 !== 7) return;
        const R = W.rng.hist;
        if (chance(R, 0.95)) return;

        const candidates = W.notables.filter(n => n.alive && (n.traits.includes('pious') || n.traits.includes('mystic') || n.age > 50));
        if (!candidates.length) return;
        const prophet = pick(R, candidates);

        const typeRoll = R();
        let targetId = null;
        let type = '';
        let expiryDay = day;
        let text = '';

        if (typeRoll < 0.4) {
          type = 'death';
          const t = pick(R, W.notables.filter(n => n.alive && n.id !== prophet.id));
          if (!t) return;
          targetId = t.id;
          expiryDay = day + ri(R, 1800, 5400);
          text = `Trong cơn mê sảng, ${nName(prophet)} gào thét về cái chết sắp giáng xuống đầu ${nName(t)}. Một điềm báo lạnh lẽo.`;
        } else if (typeRoll < 0.7) {
          type = 'plague';
          const t = pick(R, W.settlements);
          targetId = t.id;
          expiryDay = day + ri(R, 5400, 10800);
          text = `${nName(prophet)} cảnh báo rằng mặt đất ở ${t.name} sẽ sớm bốc mùi tử khí và bệnh tật.`;
        } else if (typeRoll < 0.95) {
          type = 'war';
          const t = pick(R, W.houses.filter(h => h.name && !h.exiled));
          if (!t) return;
          targetId = W.houses.indexOf(t);
          expiryDay = day + ri(R, 5400, 10800);
          text = `${nName(prophet)} thấy một bầu trời rực lửa trên cờ hiệu của Gia Tộc ${t.name}. Điềm báo về chiến tranh.`;
        } else {
          type = 'doom';
          const t = pick(R, W.houses.filter(h => h.name && !h.exiled));
          if (!t) return;
          targetId = W.houses.indexOf(t);
          expiryDay = day + 18000;
          text = `Một lời nguyền cổ xưa vừa được ${nName(prophet)} giáng xuống Gia Tộc ${t.name}. Lời sấm truyền một kết cục tận diệt.`;
        }

        const omen = { id: day + '_' + prophet.id, prophetId: prophet.id, targetId, type, issueDay: day, expiryDay };
        if (!W.narrative.activeOmens) W.narrative.activeOmens = [];
        W.narrative.activeOmens.push(omen);
        chron('myth', text, null, null, 7);
      }

      function applyWhisper(action) {
        const n = notable(action.targetId);
        if (!n || !n.alive) return;
        const R = W.rng.whisper;
        let resistance = 0.2;
        let success = false;

        if (action.type === 'ambition') {
          if (n.traits.includes('gentle') || n.traits.includes('content')) resistance += 0.4;
          if (chance(R, 1 - resistance)) {
            success = true;
            if (!n.traits.includes('greedy')) n.traits.push('greedy');
            if (!n.traits.includes('shrewd')) n.traits.push('shrewd');
            n.traits = n.traits.filter(t => t !== 'gentle' && t !== 'content');
          }
        } else if (action.type === 'fear') {
          if (n.traits.includes('bold') || n.traits.includes('stubborn')) resistance += 0.4;
          if (chance(R, 1 - resistance)) {
            success = true;
            if (!n.traits.includes('craven')) n.traits.push('craven');
            n.traits = n.traits.filter(t => t !== 'bold');
            if (n.house >= 0 && W.houses[n.house]) W.houses[n.house].loyalty = 100;
          }
        } else if (action.type === 'piety') {
          if (n.traits.includes('cynical') || n.traits.includes('rational')) resistance += 0.4;
          if (chance(R, 1 - resistance)) {
            success = true;
            if (!n.traits.includes('pious')) n.traits.push('pious');
            if (!n.traits.includes('mystic')) n.traits.push('mystic');
            n.traits = n.traits.filter(t => t !== 'cynical');
          }
        } else if (action.type === 'malice') {
          if (n.traits.includes('just') || n.traits.includes('gentle') || n.traits.includes('forgiving')) resistance += 0.4;
          if (chance(R, 1 - resistance)) {
            success = true;
            if (!n.traits.includes('cruel')) n.traits.push('cruel');
            if (!n.traits.includes('quarrelsome')) n.traits.push('quarrelsome');
            n.traits = n.traits.filter(t => t !== 'just' && t !== 'gentle');
          }
        }

        n.whisperCooldown = W.clock.day + 3600; // 10 years cooldown

        if (success) {
          chron('fate', `Một tiếng nói vô hình vang vọng trong tâm trí ${nName(n)}, gieo rắc những mầm mống bất an khôn tả.`);
        } else {
          chron('fate', `${nName(n)} cảm thấy một sự thôi thúc lạ kỳ, nhưng nhanh chóng gạt nó sang một bên.`);
        }
      }

      function tickLanguage(day) {
        if (!W.rng.lang || day % 1800 !== 150) return; // Mỗi 5 năm
        const R = W.rng.lang;

        // 1. Đột biến Tên Người
        if (chance(R, 0.4)) {
          const popularNames = Object.keys(W.nameCounts).filter(n => W.nameCounts[n] > 2);
          if (popularNames.length > 0) {
            const oldName = pick(R, popularNames);
            const vowels = ['a', 'e', 'i', 'o', 'u', 'y'];
            let newName = oldName.split('');
            const idx = Math.floor(R() * newName.length);
            if (vowels.includes(newName[idx].toLowerCase())) {
              newName[idx] = pick(R, vowels);
            } else {
              if (oldName.endsWith('ric')) newName = oldName.replace(/ric$/, pick(R, ['rek', 'rich', 'rith']));
              else if (oldName.endsWith('mund')) newName = oldName.replace(/mund$/, pick(R, ['mure', 'man', 'mon']));
              else if (oldName.endsWith('is')) newName = oldName.replace(/is$/, pick(R, ['ys', 'es', 'ia']));
              else if (oldName.endsWith('a')) newName = oldName.replace(/a$/, pick(R, ['ia', 'e', 'en']));
              else if (oldName.includes('e')) newName = oldName.replace('e', 'a');
            }
            newName = newName.join('');
            if (newName !== oldName && newName.length > 2) {
              newName = newName.charAt(0).toUpperCase() + newName.slice(1);
              const collision = W.notables.find(n => n.given === newName);
              if (!collision) {
                const isM = W.activeNamesM.includes(oldName);
                const isF = W.activeNamesF.includes(oldName);
                if (isM) W.activeNamesM.push(newName);
                if (isF) W.activeNamesF.push(newName);
                if (isM || isF) {
                  chron('flavor', `Một cái tên mới bắt đầu thịnh hành trong dân gian: ${newName}, bắt nguồn từ tên cổ ${oldName}.`);
                }
              }
            }
          }
        }

        // 2. Đột biến Tên Địa Danh
        const s = pick(R, W.settlements);
        if (s && s.mutations < 2 && day > s.nameLockedUntil) {
          const lastMutDay = s.nameHistory[s.nameHistory.length - 1].fromDay;
          const reqWait = (s.mutations + 1) * 3600; // Lần 1: 10 năm, lần 2: 20 năm
          if (day - lastMutDay > reqWait && chance(R, 0.5)) {
            let n = s.name;
            let mutated = false;

            // 2a. Sáp nhập Ruins (nếu có ruin sát cạnh < 300 khoảng cách)
            let absorbedRuin = null;
            if (s.pop > 0) {
              for (const other of W.settlements) {
                if (other !== s && other.pop === 0 && other.id !== 0) {
                  const d = Math.hypot(s.x - other.x, s.z - other.z);
                  if (d < 300) {
                    absorbedRuin = other;
                    break;
                  }
                }
              }
            }

            if (absorbedRuin && chance(R, 0.7)) {
              n = n + '-' + absorbedRuin.name;
              mutated = true;
            } else {
              if (n.endsWith('ford')) { n = n.replace(/ford$/, pick(R, ['forth', 'firth'])); mutated = true; }
              else if (n.endsWith('caster')) { n = n.replace(/caster$/, pick(R, ['chester', 'cester'])); mutated = true; }
              else if (n.endsWith('burgh')) { n = n.replace(/burgh$/, pick(R, ['bury', 'berg'])); mutated = true; }
              else if (n.endsWith('wick')) { n = n.replace(/wick$/, pick(R, ['wich', 'wyck'])); mutated = true; }
              else if (n.endsWith('stead')) { n = n.replace(/stead$/, pick(R, ['stow', 'sted'])); mutated = true; }
              else if (n.includes('ea')) { n = n.replace('ea', 'ee'); mutated = true; }
              else if (n.includes('ou')) { n = n.replace('ou', 'o'); mutated = true; }
              else if (n.endsWith('ll')) { n = n.slice(0, -1); mutated = true; }
            }

            if (mutated && n !== s.name) {
              const oldName = s.name;
              s.name = n;
              s.nameHistory.push({ name: n, fromDay: day });
              s.mutations++;
              if (absorbedRuin) {
                chron('flavor', `Thị trấn ${oldName} ngày càng mở rộng và nuốt trọn cả phế tích ${absorbedRuin.name} lân cận. Người đời nay gọi vùng đất ghép này là ${n}.`, s.x, s.z);
              } else {
                chron('flavor', `Theo dòng thời gian, cái tên ${oldName} dần bị người đời đọc chệch đi. Nay vùng đất này được gọi là ${n}.`, s.x, s.z);
              }
              if (typeof buildLabels === 'function') buildLabels();
            }
          }
        }
      }

      function tickOmens(day) {
        const myth = W.rates.myth;
        if (!myth) return;
        const R = W.rng.hist;
        if (chance(R, 0.0006 * myth)) {
          const kind = pick(R, ['comet', 'eclipse', 'redmoon', 'calf']);
          if (kind === 'comet') sendComet(day);
          else if (kind === 'eclipse') {
            W.eclipseUntil = performance.now() + 20000;
            chron('myth', pick(R, [
              'The sun was eaten at midday and given back grudgingly. The hens went to roost; the wise said nothing.',
              'At noon a shadow crossed the sun, and for a hundred heartbeats every bell in the realm rang itself hoarse.',
              'The sun wore black. Ploughs stopped mid-furrow, and three confessions were made that had waited years.',
              'Day became a bruise-colored dusk. The astronomers called it natural, which convinced no one.',
              'The sun failed, and was restored. The price of candles did not come down for a month.'
            ]), W.settlements[0].x, W.settlements[0].z, 8);
            bumpUnrest(4 * myth);
          } else if (kind === 'redmoon') {
            W.redMoonUntil = day + 2;
            chron('myth', pick(R, [
              'The moon rose red as a wound. Doors were barred early, and prayers said twice.',
              'A copper moon hung low the whole night. The dogs would not stop; neither would the rumors.',
              'The moon came up the color of old blood. The midwives report a busy, uneasy night.',
              'A red moon stood over the realm like a sealed letter no one wished to open.'
            ]), null, null, 6);
            bumpUnrest(3 * myth);
          } else {
            const s = pick(R, W.settlements);
            chron('myth', pick(R, [
              'A two-headed calf was born near ' + s.name + '; it lived an hour and will be argued over for a generation.',
              'It rained frogs for the length of a psalm at ' + s.name + '. The priest preached on it for a month; the frogs kept their own counsel.',
              'A lamb was born near ' + s.name + ' with a mark like a crown. It was bought thrice, stolen twice, and eaten once.',
              'The bees of ' + s.name + ' swarmed the church tower and would not be moved. The wardens call it devotion; the beekeeper calls it theft.',
              'A well at ' + s.name + ' gave sweet water where it had always given brack. First came pilgrims, then peddlers, then a toll.'
            ]), s.x, s.z, 5);
            bumpUnrest(2);
          }
        }
        if (myth === 2 && !W.prophet && chance(R, 0.0008)) {
          const p = makeNotable({ house: -2, age: rr(R, 40, 68), role: 'Prophet', rng: R });
          W.prophet = p.id;
          chron('myth', 'Một nhà tiên tri dạo bước trên các nẻo đường, đi chân trần và ồn ào. Đám đông tụ tập. Còn ngũ cốc thì không.', W.settlements[0].x, W.settlements[0].z, 6);
        }
        if (W.prophet && chance(R, 0.004)) {
          const p = notable(W.prophet);
          if (!p || !p.alive) W.prophet = null;
          else chron('myth', 'Nhà tiên tri ' + p.given + ' gào thét ' + pick(R, ['rằng sự hủy diệt sẽ giáng xuống các kho lúa', 'rằng dòng sông sẽ nhớ lại lòng chảo xưa của nó', 'tai ương cho những kẻ đội vương miện', 'rằng những vì sao chẳng nợ con người điều gì']) + '.', null, null);
        }
      }

      // --- the dragon ---
      function tickDragon(day) {
        const myth = W.rates.myth;
        const D = W.dragon;
        if (!myth || !D || D.dead) return;
        const R = W.rng.hist;
        if (D.state === 'sleeping') {
          if (day < D.sleepUntil) return;
          let greedPenalty = W.treasury > 50000 ? (W.treasury / 20000) * 0.001 : 0;
          const p = (clamp((W.treasury - 8000) / 9.5e8, 0, 0.0005) + greedPenalty) * myth * W.rates.disaster;
          if (chance(R, p)) wakeDragon(day);
        } else if ((day - D.phaseStart) / D.phaseDur >= 1) {
          advanceDragon(day);
        }
      }
      function wakeDragon(day) {
        const D = W.dragon;
        if (!D || D.dead || D.state !== 'sleeping') return;
        D.state = 'outbound'; D.phaseStart = day; D.phaseDur = 1.2;
        D.target = W.settlements[0];
        ensureDragonMesh();
        chron('myth', D.name + ' is awake. Shepherds on the high pastures saw wings against the stars, and did not stay to count them.', W.peak.x, W.peak.z, 10);
      }
      function advanceDragon(day) {
        const D = W.dragon, R = W.rng.hist, t = D.target;
        if (D.state === 'outbound') {
          D.state = 'raiding'; D.phaseStart = day; D.phaseDur = 0.8;
          igniteFire(t, 'dragonfire', day);
          igniteFire(t, 'dragonfire', day);
          const take = Math.min(Math.max(0, W.treasury) * 0.35, 20000);
          W.treasury -= take; D.hoard += take;
          chron('myth', D.name + ' fell upon ' + t.name + ', took ' + fmt(Math.round(take)) + ' marks of the crown’s gold, and left fire for a receipt.', t.x, t.z, 10);
        } else if (D.state === 'raiding') {
          D.state = 'homing'; D.phaseStart = day; D.phaseDur = 1.2;
        } else if (D.state === 'homing') {
          D.state = 'sleeping';
          D.sleepUntil = day + ri(R, 700, 1600);
          if (D.mesh) D.mesh.visible = false;
          const mon = notable(W.pol.monarch);
          const bold = mon && mon.traits.indexOf('bold') >= 0;
          if (mon && mon.alive && (bold || chance(R, 0.35))) {
            if (chance(R, bold ? 0.45 : 0.28)) {
              D.dead = true;
              W.treasury += D.hoard;
              if (!mon.epithet) mon.epithet = 'the Dragonslayer';
              W.pol.legitimacy = clamp(W.pol.legitimacy + 20, 0, 100);
              chron('myth', monarchTitle(mon) + ' rode to the mountain with picked men and came down with the head. The hoard — ' + fmt(Math.round(D.hoard)) + ' marks — came after, on eleven mules.', W.peak.x, W.peak.z, 10);
            } else {
              chron('myth', monarchTitle(mon) + ' went up the mountain against ' + D.name + ', and did not come down. The dragon sleeps on gold.', W.peak.x, W.peak.z, 10);
              killNotable(mon, 'in dragonfire on the mountain', day);
            }
          } else {
            const trib = Math.min(Math.max(0, W.treasury) * 0.25, 8000);
            W.treasury -= trib; D.hoard += trib;
            D.sleepUntil = day + 1800;
            chron('myth', 'Đồ cống nạp đã được đưa lên núi — ' + fmt(Math.round(trib)) + ' đồng vàng — và vương quốc đã tự mua cho mình năm năm bầu trời yên tĩnh.', W.peak.x, W.peak.z, 8);
          }
        }
      }

      /* ---------- landmarks: shrines, windmills, abbeys, hermits, fallen stars ---------- */
      function landmarkMesh(kind, rng) {
        const gb = GB();
        if (kind === 'shrine') {
          const st = jit(rng, hexRGB(PAL.stoneWall), 0.05);
          gbBox(gb, 0, -0.4, 0, 1.5, 0.5, 1.5, shade(st, 0.9));
          gbBox(gb, 0, 0.1, 0, 0.8, 1.7, 0.8, st);
          gbGableRoof(gb, 0, 1.8, 0, 1.1, 1.1, 0.55, roofColFor(3, rng), st, 0.18);
          gbBox(gb, 0, 1.05, 0.42, 0.4, 0.5, 0.06, hexRGB(0xc9a227));
        } else if (kind === 'windmill') {
          const wall = jit(rng, hexRGB(PAL.plaster), 0.05);
          gbBox(gb, 0, -2.2, 0, 4.4, 9.7, 4.4, wall);
          gbBox(gb, 0, 7.5, 0, 3.6, 1.6, 3.6, shade(wall, 0.94));
          gbPyramidRoof(gb, 0, 9.1, 0, 3.8, 3.8, 2.2, roofColFor(2, rng));
          gbBox(gb, 0, 0.2, 2.3, 1.1, 2, 0.2, hexRGB(PAL.door));
        } else if (kind === 'monastery') {
          const st = jit(rng, hexRGB(PAL.stoneWall), 0.04);
          gbBox(gb, 0, -2.2, 2, 7, 7.4, 12, st);
          gbGableRoof(gb, 0, 5.2, 2, 7, 12, 3, roofColFor(3, rng), st);
          gbBox(gb, 0, -2.2, -7.5, 3.6, 12.2, 3.6, shade(st, 0.95));
          gbPyramidRoof(gb, 0, 10, -7.5, 3.7, 3.7, 3, roofColFor(3, rng));
          gbBox(gb, 0, 12.9, -7.5, 0.2, 1, 0.2, hexRGB(0xc9a227));
          gbBox(gb, -9, -2.2, 0, 6, 5.2, 9, jit(rng, hexRGB(PAL.plaster), 0.04));
          gbGableRoof(gb, -9, 3, 0, 6, 9, 2, roofColFor(2, rng), st);
          // cloister wall
          gbBoxRot(gb, -13, -8, 8, -8, -2.2, 4.6, 0.9, st);
          gbBoxRot(gb, 8, -8, 8, 10, -2.2, 4.6, 0.9, st);
          gbBoxRot(gb, 8, 10, -13, 10, -2.2, 4.6, 0.9, st);
          gbBoxRot(gb, -13, 10, -13, -8, -2.2, 4.6, 0.9, st);
          // orchard
          for (let k = 0; k < 4; k++) {
            const local = GB();
            gbCylinder(local, 0, 0, 0, 0.25, 2, 5, hexRGB(PAL.trunk));
            gbBlobOct(local, 0, 2.6, 0, 1.7, 1.5, 1.7, hexRGB(PAL.decLo), hexRGB(PAL.decHi), hexRGB(PAL.decAutLo), hexRGB(PAL.decAutHi), rr(rng, 0, 3));
            gbAppend(gb, local, -10 + (k % 2) * 4, -1.4, 12 + ((k / 2) | 0) * 4, 0, rr(rng, 0.8, 1.1));
          }
        } else if (kind === 'hermitage') {
          const wall = jit(rng, hexRGB(PAL.wattle), 0.06);
          gbBox(gb, 0, -0.6, 0, 3.4, 2.4, 3.8, wall);
          gbGableRoof(gb, 0, 1.8, 0, 3.4, 3.8, 1.6, jit(rng, hexRGB(PAL.thatch), 0.07), wall);
          gbBox(gb, 2.6, -0.2, 1.4, 0.5, 1.5, 0.5, hexRGB(PAL.stoneWall2));
        } else { // starstone
          gbBlobOct(gb, 0, 0.5, 0, 2.1, 1.2, 1.8, [0.1, 0.09, 0.1], [0.25, 0.22, 0.26], [0, 0, 0], [0, 0, 0], 0.7);
          gbBlobOct(gb, 1.4, 0.2, 0.8, 0.9, 0.5, 0.8, [0.12, 0.11, 0.12], [0.3, 0.27, 0.3], [0, 0, 0], [0, 0, 0], 1.8);
        }
        return new THREE.Mesh(gbToGeometry(gb), MAT.world);
      }
      function addLandmark(kind, x, z, name, day) {
        const rng = W.rng.hist;
        const mesh = landmarkMesh(kind, rng);
        const seat = { shrine: 0.35, windmill: 0.9, monastery: 0.9, hermitage: 0.4, starstone: 0.4 }[kind] || 0.5;
        mesh.position.set(x, hAt(x, z) + seat, z);
        mesh.rotation.y = rr(rng, 0, 6.28);
        mesh.castShadow = true;
        scene.add(mesh);
        const lm = { kind, x, z, name, day, mesh };
        W.landmarks.push(lm);
        if (kind === 'windmill') {
          // sails that actually turn: four cloth quads in the local YZ plane, spun about x
          const arm = hexRGB(PAL.timber), cloth = hexRGB(0xe6ddc4);
          const gbS2 = GB();
          for (let k = 0; k < 4; k++) {
            const a = k * Math.PI / 2;
            const dy = Math.sin(a), dz = Math.cos(a);
            gbQuad(gbS2, [0.15, 0.6 * dy, 0.6 * dz], [0.15, 5.2 * dy, 5.2 * dz],
              [0.15, 5.2 * dy + 1.4 * dz, 5.2 * dz - 1.4 * dy], [0.15, 0.6 * dy + 1.4 * dz, 0.6 * dz - 1.4 * dy], cloth);
            gbQuad(gbS2, [0.13, 5.2 * dy, 5.2 * dz], [0.13, 0.6 * dy, 0.6 * dz],
              [0.13, 0.6 * dy + 1.4 * dz, 0.6 * dz - 1.4 * dy], [0.13, 5.2 * dy + 1.4 * dz, 5.2 * dz - 1.4 * dy], shade(cloth, 0.85));
            gbBox(gbS2, 0.1, 0, 0, 0.24, 0.4, 0.4, arm);
          }
          const rotor = new THREE.Mesh(gbToGeometry(gbS2), MAT.world);
          rotor.rotation.order = 'YXZ';
          rotor.position.set(x + Math.sin(mesh.rotation.y) * 2.6, hAt(x, z) + 8.2, z + Math.cos(mesh.rotation.y) * 2.6);
          rotor.rotation.y = mesh.rotation.y + Math.PI / 2;
          rotor.castShadow = true;
          scene.add(rotor);
          lm.rotor = rotor;
          W.wheelMeshes.push(rotor);
        }
        return lm;
      }
      function tickLandmarks(day) {
        const R = W.rng.hist;
        if (W.landmarks.length > 12) return;
        const doy = day % 360;
        // shrines at the roadsides
        if (doy === 77 && chance(R, 0.3)) {
          const rd = pick(R, W.roads);
          if (rd && rd.pts.length > 4) {
            const p = rd.pts[(rd.pts.length * rr(R, 0.3, 0.7)) | 0];
            const a = rr(R, 0, 6.28);
            const x = p.x + Math.cos(a) * 14, z = p.z + Math.sin(a) * 14;
            let clear = !W.landmarks.some(l => dist2d(x, z, l.x, l.z) < 300);
            W.settlements.forEach(s => { if (dist2d(x, z, s.x, s.z) < s.R + 60) clear = false; });
            if (clear) {
              addLandmark('shrine', x, z, 'a wayside shrine', day);
              chron('realm', 'Một miếu thờ các vị thánh đường bộ đã được dựng lên nơi ngã rẽ gần ' + nearestSettlement(x, z).s.name + '; những phu xe để lại vài đồng xu và mang đi sự may mắn.', x, z, 3);
            }
          }
        }
        // windmills on hills above big, mill-less towns
        if (doy === 133) {
          for (const s of W.settlements) {
            if (s.windmill || W.landmarks.filter(l => l.kind === 'windmill').length >= 3) continue;
            // the water mill can no longer keep pace, or there was never one to begin with
            const need = s.pop > 700 || (s.pop > 420 && !W.mills.some(m => dist2d(m.x, m.z, s.x, s.z) < 300));
            if (!need) continue;
            let best = null, bh = s.y + 3.5;
            for (let a = 0; a < 24; a++) {
              const ang = a / 24 * Math.PI * 2, d = s.R * 1.2 + 50 + (a % 2) * 70;
              const hx = s.x + Math.cos(ang) * d, hz = s.z + Math.sin(ang) * d;
              const gi = idx(Math.round(worldToGrid(hx)), Math.round(worldToGrid(hz)));
              if (W.waterMask[gi]) continue;
              const h = hAt(hx, hz);
              if (h > bh && slopeAt(hx, hz) < 0.25) { bh = h; best = { x: hx, z: hz }; }
            }
            if (best) {
              s.windmill = true;
              addLandmark('windmill', best.x, best.z, 'the windmill of ' + s.name, day);
              chron('realm', s.name + ' has raised a windmill on the hill; children argue over whether it is a giant.', best.x, best.z, 4);
              break;
            }
          }
        }
        // an abbey, once in a long while
        if (doy === 201 && chance(R, 0.05) && !W.landmarks.some(l => l.kind === 'monastery')) {
          for (let t = 0; t < 80; t++) {
            const x = rr(R, -2300, 2300), z = rr(R, -2300, 2300);
            const gi = idx(Math.round(worldToGrid(x)), Math.round(worldToGrid(z)));
            if (W.waterMask[gi] || W.B[gi] === 4 || slopeAt(x, z) > 0.12) continue;
            let far = true;
            W.settlements.forEach(s => { if (dist2d(x, z, s.x, s.z) < 550) far = false; });
            if (!far) continue;
            const saint = pick(R, (W.activeNamesM || NAMES_M).concat(W.activeNamesF || NAMES_F));
            const nm = 'the Abbey of Saint ' + saint;
            const lm = addLandmark('monastery', x, z, nm, day);
            addLabelRaw(x, z, 'geo', nm, 20, null);
            clearTreesAround({ x, z, clearedR: 0, R: 40 }, 55);
            chron('crown', nm + ' is founded in the quiet country; the brothers brew, keep bees, and improve the road.', x, z, 6);
            W.pol.legitimacy = clamp(W.pol.legitimacy + 4, 0, 100);
            break;
          }
        }
        // a hermit takes to the woods
        if (doy === 288 && chance(R, 0.12) && !W.landmarks.some(l => l.kind === 'hermitage')) {
          for (let t = 0; t < 60; t++) {
            const x = rr(R, -2400, 2400), z = rr(R, -2400, 2400);
            const gi = idx(Math.round(worldToGrid(x)), Math.round(worldToGrid(z)));
            if (W.B[gi] !== 2 && W.B[gi] !== 3) continue;
            let far = true;
            W.settlements.forEach(s => { if (dist2d(x, z, s.x, s.z) < 500) far = false; });
            if (!far) continue;
            addLandmark('hermitage', x, z, 'a hermitage', day);
            chron('flavor', 'Một ẩn sĩ đã dọn đến khu rừng già gần ' + nearestSettlement(x, z).s.name + '; ông ta ban phước cho những lữ khách, và lớn tiếng chửi rủa mọi thứ khác.', x, z, 3);
            break;
          }
        }
      }
      /* ---------- rare wonders & the royal progress ---------- */
      function avgProsperity() { return W.settlements.reduce((a, s) => a + s.prosperity, 0) / Math.max(1, W.settlements.length); }
      function rareEvents(day) {
        const R = W.rng.hist, myth = W.rates.myth;
        const season = Math.floor((day % 360) / 90);
        if (!chance(R, 0.05)) return;
        const roll = R();
        if (roll < 0.15 && myth) {
          const s = pick(R, W.settlements);
          chron('myth', 'Một con nai trắng được nhìn thấy vào lúc rạng đông trong khu rừng gần ' + s.name + ', và biến mất nhẹ như hơi thở. Điều này được xem là một phước lành.', s.x, s.z, 6);
          W.pol.legitimacy = clamp(W.pol.legitimacy + 2, 0, 100);
        } else if (roll < 0.28 && myth) {
          const x = rr(R, -2200, 2200), z = rr(R, -2200, 2200);
          if (!W.waterMask[idx(Math.round(worldToGrid(x)), Math.round(worldToGrid(z)))]) {
            addLandmark('starstone', x, z, 'the fallen star', day);
            W.treasury += 400;
            chron('myth', 'Một ngôi sao bốc cháy rơi xuống những cánh đồng gần ' + nearestSettlement(x, z).s.name + '. Thợ rèn trả vàng để mua khối sắt, còn tu sĩ trả tiền để mua sự im lặng.', x, z, 8);
          }
        } else if (roll < 0.42 && W.hasCoast) {
          const hb = W.settlements.find(s => s.harbor);
          if (hb) {
            hb.stores.fish += 3200;
            chron('realm', 'Một con cá voi khổng lồ trôi dạt vào bờ gần ' + hb.name + ': một mùa bội thu dầu và thịt, và mùi tanh của nó còn vương vấn lâu hơn thế.', hb.x, hb.z, 5);
          }
        } else if (roll < 0.56 && season === 3) {
          const s = pick(R, W.settlements);
          s.unrest = Math.min(100, s.unrest + 8);
          chron('fate', 'Một mùa đông của loài sói: những bầy sói táo tợn như những kẻ thu thuế rảo bước ngay trước cổng làng ' + s.name + '. Những người chăn cừu phải ôm vũ khí mà ngủ.', s.x, s.z, 5);
        } else if (roll < 0.64 && avgProsperity() > 0.6 && W.treasury > 800) {
          W.treasury -= 350;
          W.pol.legitimacy = clamp(W.pol.legitimacy + 4, 0, 100);
          W.houses.forEach(h => { if (!h.exiled) h.loyalty = clamp(h.loyalty + 2, 0, 100); });
          const c = W.settlements[0];
          chron('crown', 'Hoàng gia tổ chức một giải đấu lớn tại ' + c.name + ': ba ngày của những ngọn giáo gãy nát, hai cái xương đòn bị gãy, và một sự bất ngờ khó quên.', c.x, c.z, 6);
        } else if (!W.progress && !W.pol.war) {
          startRoyalProgress(day);
        }
      }
      function startRoyalProgress(day) {
        const mon = notable(W.pol.monarch);
        if (!mon || !mon.alive || W.pol.regency) return;
        const R = W.rng.hist;
        const stops = W.settlements.slice(1).filter(s => s.pop > 100);
        for (let i = stops.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); const t = stops[i]; stops[i] = stops[j]; stops[j] = t; }
        stops.length = Math.min(stops.length, 3);
        if (!stops.length) return;
        const cap = W.settlements[0];
        const rt = W.routes.get('0>' + W.settlements.indexOf(stops[0])) || makeStraightRoute(cap, stops[0]);
        const a = {
          kind: 'army', hi: -1, side: 'crown', progress: true, strength: 60, morale: 1,
          commander: mon.id, from: cap, target: stops[0], stops, stopIdx: 0,
          route: rt, departDay: day, speed: 260, state: 'march', holdUntil: 0,
          pos: { x: cap.x, z: cap.z }, mesh: armyMesh(-1, 60)
        };
        cap.pop = Math.max(20, cap.pop - 36);   // the retinue rides out of the levy
        a.mesh.position.set(cap.x, hAt(cap.x, cap.z), cap.z);
        scene.add(a.mesh);
        W.armies.push(a);
        W.progress = a;
        chron('crown', monarchTitle(mon) + ' rides out on royal progress; the roads are swept ahead and complained about behind.', cap.x, cap.z, 6);
      }
      function tickReligion(day) {
        const R = W.rng.hist;
        W.settlements.forEach(s => {
          if (s.fear > 0) s.fear -= 0.02; // time heals
          if (s.fear > 60 && chance(R, 0.0003)) {
            s.fear -= 40;
            s.unrest = 100;
            chron('realm', 'Những kẻ cuồng tín ở ' + s.name + ' nổi dậy! Bị thúc đẩy bởi ký ức về những nỗi kinh hoàng trong quá khứ, chúng gào thét "Ngày tàn đã đến!" và đập phá các công trình.', s.x, s.z, 7);
            removeBuildings(s, ri(R, 1, 3));
            if (W.armies && W.armies.length < 5) {
              W.armies.push({ type: 'bandits', x: s.x, z: s.z, pX: s.x, pZ: s.z, units: ri(R, 30, 80), day: day, route: [], stops: [] });
            }
          }
        });
      }
      function progressDaily(day) {
        const a = W.progress;
        if (!a) return;
        if (W.armies.indexOf(a) < 0) { W.progress = null; return; }
        const mon = notable(W.pol.monarch);
        if (W.pol.war || !mon || !mon.alive || a.commander !== mon.id) {
          disbandArmy(a, W.settlements[0]);
          W.progress = null;
          return;
        }
        if (a.state === 'march' && (day - a.departDay) * a.speed >= a.route.dist) {
          const t = a.target;
          if (t === W.settlements[0]) {
            disbandArmy(a, W.settlements[0]);
            W.progress = null;
            chron('crown', 'Cuộc hành trình đã kết thúc; hoàng gia trở về nhà với túi tiền vơi đi và xe quà tặng nặng trĩu.', t.x, t.z, 4);
            return;
          }
          t.unrest = Math.max(0, t.unrest - 8);
          if (t.owner >= 0 && W.houses[t.owner]) W.houses[t.owner].loyalty = clamp(W.houses[t.owner].loyalty + 4, 0, 100);
          chron('crown', monarchTitle(mon) + ' came to ' + t.name + '; the town scrubbed itself raw and the ale ran out by vespers.', t.x, t.z, 6);
          a.stopIdx++;
          const next = a.stopIdx < a.stops.length ? a.stops[a.stopIdx] : W.settlements[0];
          const fi = W.settlements.indexOf(t), ni = W.settlements.indexOf(next);
          a.from = t; a.target = next;
          a.route = W.routes.get(fi + '>' + ni) || makeStraightRoute(t, next);
          a.departDay = day + 2;   // two days of feasting
        }
      }

      // ---------- the daily tick ----------
      function saveCheckpoint() {
        if (!W.checkpoints) W.checkpoints = [];
        const st = {
          day: W.clock.day, dayTicked: W.dayTicked,
          rng: { gen: W.rng.gen.getState(), hist: W.rng.hist.getState(), amb: W.rng.amb.getState(), det: W.rng.det.getState(), lang: W.rng.lang.getState(), whisper: W.rng.whisper.getState() },
          activeNamesM: [...W.activeNamesM], activeNamesF: [...W.activeNamesF], capitalRenamed: W.capitalRenamed,
          playerActions: JSON.parse(JSON.stringify(W.playerActions || [])),
          treasury: W.treasury, mana: W.mana, realmPop: W.realmPop, chroniclerId: W.chroniclerId,
          pol: JSON.parse(JSON.stringify(W.pol)),
          houses: JSON.parse(JSON.stringify(W.houses)), notables: JSON.parse(JSON.stringify(W.notables)),
          factions: JSON.parse(JSON.stringify(W.factions)),
          climate: JSON.parse(JSON.stringify(W.climate)),
          foreignPowers: JSON.parse(JSON.stringify(W.foreignPowers)),
          relics: JSON.parse(JSON.stringify(W.relics)),
          battlefields: JSON.parse(JSON.stringify(W.battlefields)),
          narrative: W.narrative ? JSON.parse(JSON.stringify(W.narrative)) : null,
          chronLen: W.chron.length, beatsLen: W.beats ? W.beats.length : 0,
          settlements: W.settlements.map(s => ({
            id: s.id, pop: s.pop, unrest: s.unrest, owner: s.owner, fear: s.fear || 0,
            origName: s.origName, name: s.name, nameHistory: JSON.parse(JSON.stringify(s.nameHistory)),
            nameLockedUntil: s.nameLockedUntil, mutations: s.mutations,
            buildings: JSON.parse(JSON.stringify(s.buildings)),
            memory: JSON.parse(JSON.stringify(s.memory || [])),
            ruins: JSON.parse(JSON.stringify(s.ruins || []))
          }))
        };
        W.checkpoints.push(st);
      }
      function loadCheckpoint(dayX) {
        if (!W.checkpoints) return;
        let best = null;
        for (const cp of W.checkpoints) if (cp.day <= dayX && (!best || cp.day > best.day)) best = cp;
        if (!best) return;
        W.clock.day = best.day; W.dayTicked = best.dayTicked;
        W.rng.gen.setState(best.rng.gen); W.rng.hist.setState(best.rng.hist); W.rng.amb.setState(best.rng.amb); W.rng.det.setState(best.rng.det);
        if (best.rng.lang) W.rng.lang.setState(best.rng.lang); else W.rng.lang = makeStream(W.seed + ':lang');
        if (best.rng.whisper) W.rng.whisper.setState(best.rng.whisper); else W.rng.whisper = makeStream(W.seed + ':whisper');
        W.activeNamesM = best.activeNamesM ? [...best.activeNamesM] : [...NAMES_M];
        W.activeNamesF = best.activeNamesF ? [...best.activeNamesF] : [...NAMES_F];
        W.capitalRenamed = best.capitalRenamed || false;
        W.playerActions = best.playerActions ? JSON.parse(JSON.stringify(best.playerActions)) : [];
        W.treasury = best.treasury; W.mana = best.mana; W.realmPop = best.realmPop; W.chroniclerId = best.chroniclerId;
        W.pol = JSON.parse(JSON.stringify(best.pol)); W.houses = JSON.parse(JSON.stringify(best.houses)); W.notables = JSON.parse(JSON.stringify(best.notables));
        W.factions = JSON.parse(JSON.stringify(best.factions));
        W.climate = JSON.parse(JSON.stringify(best.climate));
        W.foreignPowers = JSON.parse(JSON.stringify(best.foreignPowers));
        W.relics = JSON.parse(JSON.stringify(best.relics));
        W.battlefields = JSON.parse(JSON.stringify(best.battlefields));
        if (best.narrative) W.narrative = JSON.parse(JSON.stringify(best.narrative));
        W.chron.length = best.chronLen; if (W.beats) W.beats.length = best.beatsLen;
        W.agents = []; W.armies = []; // Wipe agents
        best.settlements.forEach((bs, i) => {
          const s = W.settlements[i];
          s.pop = bs.pop; s.unrest = bs.unrest; s.owner = bs.owner; s.fear = bs.fear;
          s.origName = bs.origName || s.origName;
          s.name = bs.name || s.name;
          s.nameHistory = bs.nameHistory ? JSON.parse(JSON.stringify(bs.nameHistory)) : [{ name: s.origName, fromDay: 0 }];
          s.nameLockedUntil = bs.nameLockedUntil || 0;
          s.mutations = bs.mutations || 0;
          s.buildings = JSON.parse(JSON.stringify(bs.buildings)); s.memory = JSON.parse(JSON.stringify(bs.memory)); s.ruins = JSON.parse(JSON.stringify(bs.ruins));
        });
        while (W.dayTicked < dayX) { W.dayTicked++; tickDay(W.dayTicked); }
        W.clock.day = dayX;
        W.rebuildQueue = new Set(W.settlements); W.settlements.forEach(buildSettlementMeshes);
        const sc = document.getElementById('chronScroll'); sc.innerHTML = '';
        W.chron.forEach(e => {
          const el = document.createElement('div'); el.className = 'ce ' + e.cls;
          el.innerHTML = (e.cls === 'year' ? '' : '<span class="d">' + dateStr(e.day) + '</span>') + e.text;
          sc.appendChild(el);
        });
      }
      function simAdvance(nd) {
        if (nd <= 0) return;
        W.clock.day += nd;
        W.mana = Math.min(100, (W.mana || 0) + nd * 0.1);
        let guard = 0;
        while (W.dayTicked < Math.floor(W.clock.day) && guard++ < 100000) {
          const prevDay = W.dayTicked;
          W.dayTicked++;
          tickDay(W.dayTicked);
          if (Math.floor(prevDay / 3600) !== Math.floor(W.dayTicked / 3600)) saveCheckpoint();
        }
      }

      function spawnMigration(src, dest, pop, day) {
        const R = W.rng.hist;
        const target = dest || { x: src.x + rr(R, -600, 600), z: src.z + rr(R, -600, 600) };
        const a = {
          type: 'migration', migration: true, src: src, target: target, pop: pop, side: 'neutral',
          pos: { x: src.x, z: src.z }, face: { x: target.x, z: target.z },
          departDay: day, speed: 0.15, state: 'march'
        };
        a.route = armyRoute(a.pos, target);

        a.mesh = new THREE.Group();
        const w1 = new THREE.Mesh(new THREE.BoxGeometry(2, 1.5, 3), new THREE.MeshLambertMaterial({ color: 0x8b5a2b }));
        w1.position.set(0, 0.75, 0);
        a.mesh.add(w1);
        scene.add(a.mesh);
        W.armies.push(a);
        return a;
      }

      function tickMigrations(day) {
        for (const a of W.armies.slice()) {
          if (!a.migration) continue;
          if ((day - a.departDay) * a.speed >= a.route.dist) {
            const t = a.target;
            if (t.name && t.kind !== 'ruin') {
              t.pop += a.pop;
              chron('fate', T.migration(a.src, t), t.x, t.z);
            } else {
              const outPos = { x: t.x, z: t.z, act: true }; // act: true forces founding success usually
              if (foundVillage(day, outPos)) {
                const newS = W.settlements[W.settlements.length - 1];
                newS.kind = 'outpost';
                newS.pop = a.pop;
                newS.name = 'Khu trại vô danh';
                chron('fate', T.outpost(newS), t.x, t.z);
              } else {
                chron('fate', T.migration(a.src, null), a.pos.x, a.pos.z);
              }
            }
            const idx = W.armies.indexOf(a);
            if (idx >= 0) W.armies.splice(idx, 1);
            scene.remove(a.mesh);
          }
        }
      }

      function tickLifecycle(day) {
        if (day % 30 !== 14) return;
        W.settlements.forEach(s => {
          if (s.pop <= 0 && s.kind !== 'ruin' && s.kind !== 'capital') {
            s.kind = 'ruin';
            s.name = s.name || 'Tàn tích';
            chron('fate', T.ruin(s), s.x, s.z);
            removeBuildings(s, 999);
            s.prosperity = 0;
          }
          else if (s.kind === 'outpost' && s.pop > 25) {
            s.kind = 'hamlet';
            s.name = genName(W.rng.hist);
            chron('realm', T.hamlet(s), s.x, s.z);
          }
          else if (s.kind === 'hamlet' && s.pop > 60) {
            s.kind = 'village';
            chron('realm', T.growth(s), s.x, s.z);
          }
          else if (s.kind === 'village' && s.pop > 150) {
            s.kind = 'town';
            chron('realm', T.town(s), s.x, s.z);
          }
        });
      }

      function tickFactions(day) {
        if (!W.factions) return;
        if (day % 360 !== 45) return;
        const R = W.rng.hist;
        const taxLvl = clamp((W.treasury || 0) / 20000, 0, 1);
        const warPenalty = W.pol.war ? 5 : 0;

        for (const f of W.factions) {
          let pChange = rr(R, -5, 5);
          let lChange = rr(R, -5, 5);

          if (f.id === 'church') {
            lChange += (W.mana > 50 ? 5 : -5) - taxLvl * 5;
          } else if (f.id === 'merchants') {
            lChange += -warPenalty - taxLvl * 10;
            let pros = 0; W.settlements.forEach(s => pros += s.prosperity);
            if (W.settlements.length && pros / W.settlements.length > 0.6) lChange += 10;
          } else if (f.id === 'old_nobles') {
            const newF = W.factions.find(x => x.id === 'new_nobles');
            if (newF) lChange += (newF.power > 60 ? -10 : 5);
          } else if (f.id === 'new_nobles') {
            lChange += (warPenalty ? 5 : -5);
          }

          f.power = clamp(f.power + pChange, 0, 100);
          f.loyalty = clamp(f.loyalty + lChange, 0, 100);

          if (f.loyalty < 30) {
            if (f.id === 'church') bumpUnrest(5);
            if (f.id === 'merchants') W.treasury = Math.max(0, W.treasury - 500);
          }
          if (f.loyalty < 10 && !W.pol.war && chance(R, 0.3)) {
            let hi = -1;
            W.houses.forEach((h, i) => { if (!W.houses[i].ascended && hi === -1) hi = i; });
            if (hi !== -1) {
              startWar([hi], f.name + ' đã xúi giục gia tộc ' + houseName(hi) + ' nổi dậy lật đổ ngai vàng!', day);
              f.loyalty = 50;
            }
          }
        }
      }

      function tickClimate(day) {
        const C = W.climate;
        if (!C) return;
        if (day - C.phaseStart > C.phaseDur) {
          C.phaseStart = day;
          C.phaseDur = rr(W.rng.hist, 360 * 20, 360 * 50);
          C.phase = pick(W.rng.hist, ['golden', 'ice_age', 'drought']);
          let desc = '';
          if (C.phase === 'golden') desc = 'Một thời kỳ hoàng kim bắt đầu. Khí hậu ôn hòa và mùa màng hứa hẹn bội thu trong nhiều năm tới.';
          if (C.phase === 'ice_age') desc = 'Kỷ Băng Hà nhỏ ập đến. Mùa đông sẽ kéo dài hơn và sương giá sẽ phủ kín đất đai trong hàng chục năm.';
          if (C.phase === 'drought') desc = 'Đại hạn hán bắt đầu. Các con sông cạn nước và cái nóng thiêu đốt sẽ kéo dài triền miên.';
          chron('flavor', desc, W.settlements[0].x, W.settlements[0].z, 7);
        }
      }

      function tickWolves(day) {
        const R = W.rng.hist;
        let clearedL = 0; W.settlements.forEach(s => clearedL += s.landPop);
        if (clearedL > 3000 && chance(R, 0.002)) {
          const s = pick(R, W.settlements);
          if (s && s.pop > 10) {
            s.pop -= ri(R, 2, 8);
            s.fear += 15;
            chron('fate', 'Vì rừng bị đốn hạ quá nhiều, bầy sói xám tràn vào ' + s.name + ' lúc chạng vạng, mang theo sự tĩnh lặng đầy chết chóc.', s.x, s.z, 6);
          }
        }
      }

      function tickForeignPowers(day) {
        if (!W.foreignPowers) return;
        if (day % 360 !== 120) return; // check once a year in summer
        const R = W.rng.hist;
        for (const p of W.foreignPowers) {
          p.relation += rr(R, -8, 8);
          p.relation = clamp(p.relation, -100, 100);
          if (p.relation < -30 && !W.pol.war && chance(R, 0.2)) {
            const cap = W.settlements[0];
            const ex = cap.x + rr(R, 1000, 2000) * (chance(R, 0.5) ? 1 : -1);
            const ez = cap.z + rr(R, 1000, 2000) * (chance(R, 0.5) ? 1 : -1);
            const a = spawnArmy(-1, 'rebel', { x: ex, z: ez, name: p.name }, cap, day);
            if (a) {
              a.strength = Math.round(a.strength * 1.5);
              startWar([], p.name + ' đã xua quân tràn qua biên giới, nhằm thẳng vào Vương đô!', day);
              p.relation = 50; // peace after war
            }
          } else if (p.relation > 30 && chance(R, 0.3)) {
            W.treasury += ri(R, 500, 2500);
            let t = pick(R, W.settlements);
            if (!t) t = W.settlements[0];
            chron('realm', 'Sứ giả từ ' + p.name + ' đến mang theo lụa là và vàng bạc để thiết lập giao thương.', t.x, t.z, 5);
            p.relation -= 15; // normalize
          }
        }
      }

      function tickRelics(day) {
        if (!W.relics || W.relics.length === 0) return;
        const R = W.rng.hist;
        if (chance(R, 0.005)) {
          const rel = pick(R, W.relics);
          if (rel.act === 'university') chron('myth', 'Các học giả vẫn lầm rầm về những tri thức cấm kỵ được cất giấu sâu trong Đại học cổ xưa do phép màu tạo nên.', rel.x, rel.z, 6);
          if (rel.act === 'arena') chron('myth', 'Tiếng vũ khí va chạm vẫn vang vọng từ Đấu trường vĩ đại, dù chẳng có ai bên trong.', rel.x, rel.z, 6);
          if (rel.act === 'fire') chron('myth', 'Người dân đồn rằng vết tích cháy xém do Cơn Thịnh Nộ Thần Thánh ngày xưa vẫn không bao giờ mọc cỏ lại được.', rel.x, rel.z, 6);
          if (rel.act === 'found') chron('myth', 'Một người lang thang kể lại câu chuyện về Mảnh Đất Hứa được Thần linh chỉ định từ thuở hồng hoang.', rel.x, rel.z, 6);
        }
      }

      function tickGhosts(day) {
        const R = W.rng.hist;
        if (!W.battlefields || W.battlefields.length === 0) return;
        if (chance(R, 0.005)) {
          const b = pick(R, W.battlefields);
          chron('myth', 'Những cái bóng lờ mờ mang hình thù rách nát vươn lên từ chiến trường đẫm máu năm xưa. Người dân nghe thấy tiếng gươm giáo vỡ nát trong gió.', b.x, b.z, 6);
        }
      }

      function tickDay(day) {
        if (W.playerActions && W.playerActions.length) {
          for (let i = 0; i < W.playerActions.length; i++) {
            if (W.playerActions[i].day === day && !W.playerActions[i].applied) {
              applyWhisper(W.playerActions[i]);
              W.playerActions[i].applied = true;
            }
          }
        }

        if (typeof NarrativeEngine !== 'undefined') NarrativeEngine.scan(day);
        const R = W.rng.hist;
        const season = Math.floor((day % 360) / 90), doy = day % 360;

        let target = 100 - (W.pol.unrest || 0) * 1.5;
        if (W.pol.war) target -= 50;
        if (W.climate && W.climate.phase === 'drought') target -= 30;
        if (W.climate && W.climate.phase === 'ice_age') target -= 20;
        if (W.climate && W.climate.phase === 'golden') target += 30;
        if (W.treasury > 5000) target += 20;
        W.moodScore = (W.moodScore === undefined) ? target : W.moodScore + Math.max(-1, Math.min(1, target - W.moodScore)) * (1 / 30);

        if (W.moodScore <= -50 && W.eraMood !== 'dark') {
          W.eraMood = 'dark';
          if (window.__annalsReady) document.body.classList.add('theme-dark-era');
          if (window.__annalsReady) document.body.classList.remove('theme-golden-era');
        } else if (W.moodScore > -35 && W.eraMood === 'dark') {
          W.eraMood = 'neutral';
          if (window.__annalsReady) document.body.classList.remove('theme-dark-era');
        } else if (W.moodScore >= 50 && W.eraMood !== 'golden') {
          W.eraMood = 'golden';
          if (window.__annalsReady) document.body.classList.add('theme-golden-era');
          if (window.__annalsReady) document.body.classList.remove('theme-dark-era');
        } else if (W.moodScore < 35 && W.eraMood === 'golden') {
          W.eraMood = 'neutral';
          if (window.__annalsReady) document.body.classList.remove('theme-golden-era');
        }

        // calendar entries
        if (doy === 0) {
          chron('year', T.year(Math.floor(day / 360) + 1));
          W.settlements.forEach(s => {
            if (s.historyTags) {
              s.historyTags.besieged *= 0.98;
              s.historyTags.plague *= 0.98;
              s.historyTags.trade *= 0.98;
              s.historyTags.fire *= 0.98;
            }
          });
        }
        if (doy === 271 && chance(R, 0.55)) chron('flavor', T.winter(R), null, null);
        if (doy === 150 && chance(R, 0.6)) chron('realm', 'Lễ Hạ Chí: những đống lửa rực cháy trên bãi cỏ ở ' + W.settlements[0].name + ', rượu bia được hoàng gia đài thọ, và ba lời đính ước được thề non hẹn biển trước bình minh.', W.settlements[0].x, W.settlements[0].z, 3);
        tickWeather(day);
        tickFactions(day);
        tickClimate(day);
        tickWolves(day);
        tickGhosts(day);
        tickForeignPowers(day);
        tickRelics(day);
        tickFires(day);
        tickPlague(day);
        tickReligion(day);
        tickBandits(day);
        tickOmens(day);
        tickProphecy(day);
        tickLanguage(day);
        tickDragon(day);
        tickLandmarks(day);
        if (day % 30 === 21) rareEvents(day);
        tickMigrations(day);
        tickLifecycle(day);
        progressDaily(day);
        // old ruins are cleared when good times return
        W.settlements.forEach(s => {
          if (s.ruins && s.ruins.length && day % 60 === 11) {
            const keep = s.ruins.filter(r2 => day - r2.day < 700 || s.prosperity < 0.5);
            if (keep.length !== s.ruins.length) { s.ruins = keep; W.rebuildQueue.add(s); }
          }
        });
        let realmPop = 0;
        W.settlements.forEach(s => {
          const seasonF = [0.85, 1.05, 1.5, 0.28][season] * (W.drought ? 0.4 : 1);
          const workers = Math.min(s.pop, s.landPop);   // fields and fisheries are finite
          let climateF = 1.0;
          if (W.climate) {
            if (W.climate.phase === 'golden') climateF = 1.3;
            if (W.climate.phase === 'ice_age') climateF = 0.7;
            if (W.climate.phase === 'drought') climateF = 0.5;
          }
          s.stores.grain += workers * 0.6 * s.geo.farm * W.rates.harvest * seasonF * climateF;
          if (s.geo.fish) s.stores.fish += workers * 0.45;
          s.stores.timber += workers * 0.045 * s.geo.forest;
          if (s.geo.ore) s.stores.ore += workers * 0.035;
          if (s.kind !== 'village') {
            const conv = Math.min(s.stores.ore, s.stores.timber * 0.5, workers * 0.02);
            if (conv > 0) { s.stores.ore -= conv; s.stores.timber -= conv * 0.5; s.stores.tools += conv * 0.85; }
          }
          if (s.kind === 'capital') { s.stores.cloth += workers * 0.012; s.stores.wine += workers * 0.011; }
          // eat — a mixed board: bread first, but fish stays on the table
          let eat = s.pop;
          const fishBite = Math.min(eat * 0.28, s.stores.fish);
          s.stores.fish -= fishBite; eat -= fishBite;
          const g1 = Math.min(eat, s.stores.grain); s.stores.grain -= g1; eat -= g1;
          const f1 = Math.min(eat, s.stores.fish); s.stores.fish -= f1; eat -= f1;
          if (eat > 1) s.hunger = clamp01(s.hunger + (eat / Math.max(1, s.pop)) * 0.06);
          else s.hunger = Math.max(0, s.hunger - 0.03);
          // comfort goods
          let met = 0, wants = 0;
          [['tools', 0.01], ['cloth', 0.008], ['wine', 0.006], ['timber', 0.012]].forEach(([k, r2]) => {
            const w = s.pop * r2; wants += w;
            const c = Math.min(w, s.stores[k]); s.stores[k] -= c; met += c;
          });
          const goodsMet = wants > 0 ? met / wants : 1;
          // spoilage caps
          s.stores.grain = Math.min(s.stores.grain, s.pop * 230 + 2000);
          s.stores.fish = Math.min(s.stores.fish, s.pop * 25 + 500);
          for (const k of ['timber', 'ore', 'tools', 'cloth', 'wine']) s.stores[k] = Math.min(s.stores[k], s.pop * 30 + 400);
          // population — crowding cools the cradle; emptied land refills it
          const crowd = s.pop / (s.buildings.length * 5.4 + 1);
          const rebound = 1 + clamp01(1 - s.pop / (s.landPop * 0.7)) * 1.2;
          const births = s.pop * 0.000115 * W.rates.birth * (0.7 + 0.6 * s.prosperity)
            * (s.hunger > 0.3 ? 0.35 : 1) * clamp(2.2 - crowd, 0.15, 1) * rebound;
          const deaths = s.pop * 0.000075 * W.rates.mortality * (1 + s.hunger * 7);
          s.pop = Math.max(0, s.pop + births - deaths);
          if (s.hunger > 0.25) s.hungerDead += Math.max(0, deaths - s.pop * 0.000075);
          // prosperity
          const fed = 1 - clamp01(s.hunger * 1.6);
          const target = clamp01(0.28 + fed * 0.3 + goodsMet * 0.22 + clamp01(s.tradeAct) * 0.15 + (s.kind === 'capital' ? 0.06 : 0));
          s.prosperity += (target - s.prosperity) * 0.012;
          s.tradeAct *= 0.97;
          s.unrest = clamp(s.unrest + (s.hunger > 0.3 ? 0.4 : -0.15), 0, 100);
          // growth — and when the inside fills, the built edge creeps outward.
          // sustained pressure in good times raises what the town believes it can be
          if (!s.maxB0) s.maxB0 = s.maxBuildings;
          if (!s.landPop0) s.landPop0 = s.landPop;
          const housing = s.buildings.length * 5.4;
          if (s.pop > housing * 1.12 && s.buildings.length >= s.maxBuildings &&
            s.maxBuildings < s.maxB0 * 1.9 && s.prosperity > 0.42 && chance(R, 0.06)) {
            s.maxBuildings += 1;
          }
          if (s.pop > housing && s.buildings.length < s.maxBuildings) {
            s.growthDebt += (s.pop - housing) / housing;
            if (s.growthDebt > 0.55) {
              s.growthDebt = 0;
              const want = ri(R, 1, 3);
              const before = s.buildings.length;
              tryGrowBuildings(s, want);
              if (s.buildings.length - before < want && s.growR < s.R * 1.3) {
                s.growR += 9;
                const a2 = rr(R, 0, 6.28);
                const lane = resample(chaikin([
                  { x: s.x + Math.cos(a2) * s.growR * 0.35, z: s.z + Math.sin(a2) * s.growR * 0.35 },
                  { x: s.x + Math.cos(a2 + rr(R, -0.3, 0.3)) * s.growR * 0.7, z: s.z + Math.sin(a2 + rr(R, -0.3, 0.3)) * s.growR * 0.7 },
                  { x: s.x + Math.cos(a2) * s.growR * 0.97, z: s.z + Math.sin(a2) * s.growR * 0.97 }
                ]), 14);
                for (let i2 = 0; i2 < lane.length - 1; i2++) s.segs.push({ ax: lane[i2].x, az: lane[i2].z, bx: lane[i2 + 1].x, bz: lane[i2 + 1].z, w: 3.2, kind: 'lane' });
                s.streets.push({ pts: lane, w: 3.2 });
                const felled = clearTreesAround(s, s.growR * 1.12);
                // felled woods become fields: cleared land can feed more mouths
                s.landPop = Math.min(s.landPop0 * 2.2, s.landPop + 40 + felled * 1.1);
                if (felled > 18 && day - (s.lastClearChron || 0) > 90) {
                  s.lastClearChron = day;
                  chron('realm', T.clearing(s), s.x, s.z);
                }
                W.roadsDirty = true;
              }
            }
          }
          // decay — an emptying place sheds its outer roofs
          const emptiness = s.pop / (s.buildings.length * 5.4 + 1);
          if (emptiness < 0.85 && s.buildings.length > 12) {
            s.decayDebt += (0.85 - emptiness);
            if (s.decayDebt > 2) {
              s.decayDebt = 0;
              s.decayed += removeBuildings(s, ri(R, 2, 4));
              if (s.decayed >= 8) {
                s.decayed = 0;
                chron('fate', T.abandon(s), s.x, s.z);
              }
            }
          } else s.decayDebt = Math.max(0, s.decayDebt - 0.5);
          // hungry folk take the road
          if (s.hunger > 0.45 && s.pop > 15 && chance(R, 0.02)) {
            let best = null, bd = 0;
            W.settlements.forEach(o => { if (o !== s && o.kind !== 'ruin' && daysOfFood(o) > bd + 20) { bd = daysOfFood(o); best = o; } });
            const m = s.pop * 0.15;
            s.pop -= m;
            spawnMigration(s, best, m, day);
          }
          // chronicle triggers
          if (s.hunger > 0.4 && !s.hungerFlag) {
            s.hungerFlag = true; s.reliefFlag = false; s.lastFamineChron = day;
            chron('fate', T.hungerStart(s), s.x, s.z);
          }
          if (s.hungerFlag && s.hunger > 0.6 && day - (s.lastFamineChron || day) > 60) {
            s.lastFamineChron = day;
            chron('fate', T.famineDeep(s, Math.round(s.hungerDead)), s.x, s.z);
          }
          if (s.hunger < 0.12 && s.hungerFlag) {
            s.hungerFlag = false;
            if (s.hungerDead > 12) chron('fate', T.hungerDead(s, Math.round(s.hungerDead)), s.x, s.z);
            s.hungerDead = 0;
            chron('fate', T.hungerEnd(s), s.x, s.z);
          }
          if (s.prosperity > 0.74 && !s.prosperFlag) { s.prosperFlag = true; chron('realm', T.prosper(s), s.x, s.z); }
          if (s.prosperity < 0.6) s.prosperFlag = false;
          realmPop += s.pop;
        });
        W.realmPop = realmPop;
        // the clerks keep their columns for the Charts view
        if (day % 15 === 0) {
          W.series.push({
            d: day, pop: Math.round(realmPop), gold: Math.round(W.treasury),
            pros: +(W.settlements.reduce((a2, s2) => a2 + s2.prosperity, 0) / Math.max(1, W.settlements.length)).toFixed(3),
            war: !!W.pol.war, pl: W.settlements.some(s2 => (s2.inf || 0) > 0.02)
          });
          if (W.series.length > 4800) W.series = W.series.filter((_, i2) => i2 % 2 === 0);
        }
        tickPolitics(day);
        // harvest festival of stores
        if (doy === 195) {
          let q = rr(R, 0.62, 1.38) * (W.drought ? 0.45 : 1);
          if (W.blessNext) { q = Math.max(q, 1.32); W.blessNext = false; }
          W.settlements.forEach(s => { s.stores.grain += Math.min(s.pop, s.landPop) * 155 * q * s.geo.farm * W.rates.harvest; });
          W.treasury += realmPop * 0.03 * q * (W.rates.tax / 0.12);
          chron('realm', T.harvest(q * W.rates.harvest), W.settlements[0].x, W.settlements[0].z, 3);
        }
        // treasury: market dues in; court, clerks and splendor out (rich courts spend richly)
        W.treasury += realmPop * 0.004 * (W.rates.tax / 0.12) - (8 + realmPop * 0.006 + Math.max(0, W.treasury) * 0.0016);
        W.treasury = Math.max(-500, W.treasury);
        if (W.treasury > W.nextTreasMile) {
          chron('crown', T.treasury(Math.round(W.treasury)), W.settlements[0].x, W.settlements[0].z);
          W.nextTreasMile *= 2;
        }
        // when every board is full, the landless strike out to found anew
        if (doy === 30) {
          const totalCap = W.settlements.reduce((a2, s2) => a2 + (s2.landPop || 0), 0);
          if (W.realmPop > totalCap * 0.8 && W.treasury > 300 && chance(R, 0.6)) foundVillage(day);
        }
        // the wood creeps back where no plough forbids it
        if (doy === 200) forestCreep();
        // the year's busiest road, as the clerks reckon it — and heavy roads sprout inns
        if (doy === 300 && W.pairLoads && W.pairLoads.size) {
          let bk = null, bn = 0;
          W.pairLoads.forEach((n2, k2) => { if (n2 > bn) { bn = n2; bk = k2; } });
          if (bn >= 6) {
            const parts = bk.split('~');
            const A = W.settlements[+parts[0]], B2 = W.settlements[+parts[1]];
            if (A && B2) chron('realm', T.roadRecap(A, B2, bn), (A.x + B2.x) / 2, (A.z + B2.z) / 2);
            if (bn >= 18 && W.settlements.length < 14 && A && B2) {
              const rt = W.routes.get(parts[0] + '>' + parts[1]);
              if (rt) {
                const mid = rt.pts[(rt.pts.length / 2) | 0];
                let near = false;
                W.settlements.forEach(s2 => { if (dist2d(mid.x, mid.z, s2.x, s2.z) < 540) near = true; });
                if (!near) foundVillage(day, mid);
              }
            }
          }
          W.pairLoads.clear();
        }
        // trade
        spawnTraders(day);
        processArrivals(day);
        // quiet-season filler
        if (day - W.lastChronDay > 42 && chance(R, 0.3)) chron('flavor', T.flavor(R), null, null);
      }

      /* =======================================================================
         CAMERA
         ======================================================================= */
      const CAM = {
        focus: new THREE.Vector3(), focusT: new THREE.Vector3(),
        yaw: 0.9, yawT: 0.9, pitchOff: 0, pitchOffT: 0,
        t: 0.95, tT: 0.62, radius: 3000, intro: true, lastInput: 0, follow: null
      };
      function tFromAlt(alt) { return clamp((Math.log(clamp(alt, 9, 4300)) - Math.log(9)) / (Math.log(4300) - Math.log(9)), 0, 1); }
      function flyTo(x, z, alt) {
        CAM.focusT.set(clamp(x, -2850, 2850), 0, clamp(z, -2850, 2850));
        if (alt) CAM.tT = tFromAlt(alt);
        CAM.lastInput = performance.now();
        CAM.intro = false;
      }
      function updateCamera(dt, nowMs) {
        if (W.witnessProxy) {
          CAM.follow = null;
          const m = W.witnessProxy.position;
          CAM.focusT.set(clamp(m.x, -2850, 2850), 0, clamp(m.z, -2850, 2850));
          CAM.tT = 0.01;
          CAM.pitchOffT = -0.15;
        }
        else if (CAM.follow) {
          if (W.agents.indexOf(CAM.follow) < 0 && (!W.armies || W.armies.indexOf(CAM.follow) < 0)) CAM.follow = null;
          else {
            const m = CAM.follow.mesh.position;
            CAM.focusT.set(clamp(m.x, -2850, 2850), 0, clamp(m.z, -2850, 2850));
          }
        }
        if (nowMs - CAM.lastInput > 22000 && !CAM.follow && CAM.tT > 0.5) CAM.yawT += dt * 0.012;
        const rate = CAM.intro ? 0.4 : 6;
        const kF = 1 - Math.exp(-dt * (CAM.intro ? 0.6 : 4.5)), kA = 1 - Math.exp(-dt * 7), kT = 1 - Math.exp(-dt * rate);
        CAM.focus.lerp(CAM.focusT, kF);
        CAM.yaw += (CAM.yawT - CAM.yaw) * kA;
        CAM.pitchOff += (CAM.pitchOffT - CAM.pitchOff) * kA;
        CAM.t += (CAM.tT - CAM.t) * kT;
        if (CAM.intro && Math.abs(CAM.t - CAM.tT) < 0.015) CAM.intro = false;
        const R = Math.exp(lerp(Math.log(9), Math.log(4300), CAM.t));
        CAM.radius = R;
        const pitch = clamp(lerp(0.30, 1.42, smooth(CAM.t)) + CAM.pitchOff, 0.14, 1.50);
        const fy = hAt(CAM.focus.x, CAM.focus.z);
        const horiz = Math.cos(pitch) * R;
        const px = CAM.focus.x + Math.sin(CAM.yaw) * horiz;
        const pz = CAM.focus.z + Math.cos(CAM.yaw) * horiz;
        let py = fy + Math.sin(pitch) * R;
        const gy = hAt(px, pz) + 3.5;
        if (py < gy) py = gy;
        camera.position.set(px, py, pz);
        if (CAM.shakeUntil && nowMs < CAM.shakeUntil) {
          const m = (CAM.shakeMag || 4) * (CAM.shakeUntil - nowMs) / 2600;
          camera.position.x += (Math.random() - 0.5) * m;
          camera.position.y += (Math.random() - 0.5) * m * 0.6;
          camera.position.z += (Math.random() - 0.5) * m;
        }
        camera.lookAt(CAM.focus.x, fy + 2.5, CAM.focus.z);
        camera.near = clamp(R * 0.02, 0.5, 50);
        camera.updateProjectionMatrix();
        skyMesh.position.copy(camera.position);
      }
      function groundHit(clientX, clientY) {
        const nx = (clientX / innerWidth) * 2 - 1, ny = -(clientY / innerHeight) * 2 + 1;
        _ray.setFromCamera({ x: nx, y: ny }, camera);
        const o = _ray.ray.origin, d = _ray.ray.direction;
        let t = 0, prevT = 0;
        for (let i = 0; i < 900; i++) {
          t += Math.max(6, t * 0.02);
          if (t > 13000) return null;
          const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
          if (y > 2600 && d.y > 0) return null;
          if (y < hAt(x, z)) {
            let lo = prevT, hi2 = t;
            for (let k = 0; k < 14; k++) {
              const m = (lo + hi2) / 2;
              const yy = o.y + d.y * m;
              if (yy < hAt(o.x + d.x * m, o.z + d.z * m)) hi2 = m; else lo = m;
            }
            const m = (lo + hi2) / 2;
            return new THREE.Vector3(o.x + d.x * m, o.y + d.y * m, o.z + d.z * m);
          }
          prevT = t;
        }
        return null;
      }
      const _ray = new THREE.Raycaster();
      function initInput() {
        const el = renderer.domElement;
        let drag = null, pinch = null;
        const ptrs = new Map();
        const lastTap = { t: 0, x: 0, y: 0 };
        function panBy(dx, dy) {
          CAM.follow = null;
          const sc = CAM.radius * 0.0016;
          const fx = -Math.sin(CAM.yaw), fz = -Math.cos(CAM.yaw);
          const rx = Math.cos(CAM.yaw), rz = -Math.sin(CAM.yaw);
          CAM.focusT.x = clamp(CAM.focusT.x + (-rx * dx - fx * dy) * sc, -2850, 2850);
          CAM.focusT.z = clamp(CAM.focusT.z + (-rz * dx - fz * dy) * sc, -2850, 2850);
        }
        el.addEventListener('pointerdown', e => {
          ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
          try { el.setPointerCapture(e.pointerId); } catch (_) { }
          CAM.lastInput = performance.now(); CAM.intro = false;
          if (ptrs.size === 2) {
            // second finger down: the gesture becomes pinch-zoom / two-finger pan
            drag = null;
            const [a, b] = [...ptrs.values()];
            pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
          } else if (ptrs.size === 1) {
            drag = { btn: e.button, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, touch: e.pointerType === 'touch' };
          } else { drag = null; pinch = null; }
        });
        el.addEventListener('pointermove', e => {
          const p = ptrs.get(e.pointerId);
          if (p) { p.x = e.clientX; p.y = e.clientY; }
          if (pinch && ptrs.size === 2) {
            CAM.lastInput = performance.now();
            const [a, b] = [...ptrs.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
            CAM.tT = clamp(CAM.tT + (pinch.d - d) * 0.0016, 0, 1);
            if (cx !== pinch.cx || cy !== pinch.cy) panBy(cx - pinch.cx, cy - pinch.cy);
            pinch.d = d; pinch.cx = cx; pinch.cy = cy;
            return;
          }
          if (!drag) return;
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          drag.x = e.clientX; drag.y = e.clientY;
          if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5) drag.moved = true;
          CAM.lastInput = performance.now();
          if (drag.btn === 0) {
            CAM.yawT -= dx * 0.0052;
            CAM.pitchOffT = clamp(CAM.pitchOffT + dy * 0.0034, -0.65, 0.65);
          } else {
            panBy(dx, dy);
          }
        });
        const endPtr = e => {
          ptrs.delete(e.pointerId);
          if (ptrs.size < 2) pinch = null;
          if (drag && drag.btn === 0 && !drag.moved) {
            if (drag.touch) {
              // double-tap travels; a single tap inspects
              const now = performance.now();
              if (now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 36) {
                lastTap.t = 0;
                const hit = groundHit(e.clientX, e.clientY);
                if (hit) { flyTo(hit.x, hit.z); if (CAM.tT > 0.6) CAM.tT -= 0.14; }
              } else {
                lastTap.t = now; lastTap.x = e.clientX; lastTap.y = e.clientY;
                doPick(e.clientX, e.clientY);
              }
            } else doPick(e.clientX, e.clientY);
          }
          if (ptrs.size === 0) drag = null;
        };
        el.addEventListener('pointerup', endPtr);
        el.addEventListener('pointercancel', endPtr);
        el.addEventListener('wheel', e => {
          e.preventDefault();
          CAM.lastInput = performance.now(); CAM.intro = false;
          // scale by delta magnitude: a mouse wheel clicks in ~120px steps, a trackpad
          // streams dozens of small events per second — sign-stepping made trackpads slam
          let dy = e.deltaY;
          if (e.deltaMode === 1) dy *= 33; else if (e.deltaMode === 2) dy *= innerHeight;
          // trackpad pinch arrives as ctrl+wheel with small deltas: give it more gain
          const step = clamp(dy * (e.ctrlKey ? 0.0028 : 0.00048), -0.09, 0.09);
          if (step < 0) {
            const hit = groundHit(e.clientX, e.clientY);
            if (hit) CAM.focusT.lerp(new THREE.Vector3(clamp(hit.x, -2850, 2850), 0, clamp(hit.z, -2850, 2850)), clamp(-step * 3.2, 0, 0.2));
          }
          CAM.tT = clamp(CAM.tT + step, 0, 1);
        }, { passive: false });
        // Safari's trackpad pinch never reaches the wheel handler — it fires proprietary
        // gesture events (and zooms the page unless we claim them)
        let gestT = null;
        el.addEventListener('gesturestart', e => { e.preventDefault(); gestT = CAM.tT; });
        el.addEventListener('gesturechange', e => {
          e.preventDefault();
          if (gestT === null) return;
          CAM.lastInput = performance.now(); CAM.intro = false;
          CAM.tT = clamp(gestT - Math.log2(e.scale || 1) * 0.5, 0, 1);
        });
        el.addEventListener('gestureend', e => { e.preventDefault(); gestT = null; });
        el.addEventListener('dblclick', e => {
          const hit = groundHit(e.clientX, e.clientY);
          if (hit) {
            flyTo(hit.x, hit.z);
            if (CAM.tT > 0.6) CAM.tT -= 0.14;
          }
        });
        el.addEventListener('contextmenu', e => e.preventDefault());
        window.addEventListener('keydown', e => {
          if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
          const k = e.key.toLowerCase();
          if (k === ' ') { togglePause(); e.preventDefault(); }
          else if (k >= '1' && k <= '5') { setSpeed(parseInt(k)); }
          else if (k === 'h') { toggleUI(); }
          else if (k === 'l') { labelsOn = !labelsOn; }
          else if (k === 'f') { statsOn = !statsOn; document.getElementById('stats').style.display = statsOn ? 'block' : 'none'; }
          else if (k === 't') { if (W && W.sceneReady) setTerritory(!territoryOn); }
          else if (k === 'c') { if (W && W.sceneReady) setWatch(!watchMode); }
          else if (k === 'g') { setDirector(!directorOn); }
          else if (k === 'escape') {
            hideInspector(); CAM.follow = null;
            if (W && W.pendingAct) { W.pendingAct = null; document.body.classList.remove('aiming'); }
            if (watchMode) setWatch(false);
          }
        });
      }

      /* =======================================================================
         TIME, SKY & SEASONS
         ======================================================================= */
      const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
      const GLYPHS = ['❀', '☀', '🍁', '❅'];
      const SKYKEY = [
        [0.000, 0x0b1124, 0x1b2340, 0xbcc9f4, 0x11172b, 0x262f4e, 0x16161f, 0.21, 0.34],
        [0.205, 0x0b1124, 0x1b2340, 0xbcc9f4, 0x11172b, 0x262f4e, 0x16161f, 0.21, 0.34],
        [0.255, 0x3d4a7d, 0xe0975e, 0xffb670, 0xb59a7e, 0x6f74a0, 0x463e33, 0.55, 0.44],
        [0.315, 0x6d9cc7, 0xe3e4cc, 0xfff0cd, 0xd7d0b4, 0x9cb4d0, 0x67684f, 1.02, 0.58],
        [0.500, 0x5b90c3, 0xd9e0cf, 0xfff4d8, 0xd2d3bb, 0xa3bcd4, 0x6d6d55, 1.06, 0.62],
        [0.655, 0x567aab, 0xe7c489, 0xffdda6, 0xd6c09b, 0x93a4bd, 0x655d47, 0.95, 0.56],
        [0.735, 0x37436f, 0xd8804f, 0xff9c60, 0x8f7468, 0x6d6f95, 0x423a30, 0.45, 0.40],
        [0.795, 0x0b1124, 0x1b2340, 0xbcc9f4, 0x11172b, 0x262f4e, 0x16161f, 0.21, 0.34],
        [1.000, 0x0b1124, 0x1b2340, 0xbcc9f4, 0x11172b, 0x262f4e, 0x16161f, 0.21, 0.34]
      ];
      const _K = { zen: { r: 0, g: 0, b: 0 }, hor: { r: 0, g: 0, b: 0 }, sun: { r: 0, g: 0, b: 0 }, fog: { r: 0, g: 0, b: 0 }, hemiS: { r: 0, g: 0, b: 0 }, hemiG: { r: 0, g: 0, b: 0 }, sunI: 1, hemiI: 0.6 };
      function lerpKeys(tod) {
        let i = 0;
        while (i < SKYKEY.length - 2 && SKYKEY[i + 1][0] < tod) i++;
        const a = SKYKEY[i], b = SKYKEY[i + 1];
        const f = clamp01((tod - a[0]) / Math.max(1e-6, b[0] - a[0]));
        lerpHex(a[1], b[1], f, _K.zen); lerpHex(a[2], b[2], f, _K.hor);
        lerpHex(a[3], b[3], f, _K.sun); lerpHex(a[4], b[4], f, _K.fog);
        lerpHex(a[5], b[5], f, _K.hemiS); lerpHex(a[6], b[6], f, _K.hemiG);
        _K.sunI = lerp(a[7], b[7], f); _K.hemiI = lerp(a[8], b[8], f);
        return _K;
      }
      function seasonWeights(day) {
        const d = ((day % 360) + 360) % 360;
        const w = [0, 0, 0, 0]; let sum = 0;
        for (let s = 0; s < 4; s++) {
          const c = s * 90 + 45;
          let dd = Math.abs(d - c); dd = Math.min(dd, 360 - dd);
          w[s] = clamp01((57 - dd) / 24); sum += w[s];
        }
        for (let s = 0; s < 4; s++) w[s] /= sum;
        return w;
      }
      const _sunDir = new THREE.Vector3(), _moonDir = new THREE.Vector3(), _lightDir = new THREE.Vector3();
      let shadowsOn = true;
      function updateSkyAndLight(nowSec) {
        // seasons colour the world through a slow real-time filter, so the fastest
        // speeds read as a calm blend instead of a strobing year
        const raw = seasonWeights(W.clock.day);
        if (!W.sv) { W.sv = raw.slice(); W.svLast = nowSec; }
        const kS = 1 - Math.exp(-Math.max(0, nowSec - (W.svLast || nowSec)) / 5);
        W.svLast = nowSec;
        for (let i = 0; i < 4; i++) W.sv[i] += (raw[i] - W.sv[i]) * kS;
        const sw = W.sv;
        SH.uAutumn.value = sw[2];
        SH.uSpring.value = sw[0] * 0.9;
        SH.uSnow.value = smooth(sw[3]);
        const maxElev = 0.82 * sw[0] + 1.02 * sw[1] + 0.76 * sw[2] + 0.48 * sw[3];
        const rise = lerp(0.300, 0.215, (maxElev - 0.48) / (1.15 - 0.48));
        const set = 1 - rise;
        let sunElev, prog, isDay;
        if (renderTod >= rise && renderTod <= set) {
          prog = (renderTod - rise) / (set - rise);
          sunElev = Math.sin(Math.PI * prog) * maxElev;
          isDay = true;
        } else {
          const nightLen = 1 - set + rise;
          prog = renderTod > set ? (renderTod - set) / nightLen : (renderTod + 1 - set) / nightLen;
          sunElev = -Math.sin(Math.PI * prog) * 0.55;
          isDay = false;
        }
        const az = lerp(0.55, Math.PI - 0.55, prog) + Math.PI * 0.5;
        _sunDir.set(Math.cos(sunElev) * Math.cos(az), Math.sin(sunElev), Math.cos(sunElev) * Math.sin(az));
        const mEl = isDay ? -0.4 : Math.sin(Math.PI * prog) * 0.72;
        const mAz = az + Math.PI * 0.9;
        _moonDir.set(Math.cos(mEl) * Math.cos(mAz), Math.sin(mEl), Math.cos(mEl) * Math.sin(mAz));
        const night = clamp01(-sunElev / 0.10);
        SH.uNightG.value = night; WATERU.uNight.value = night;
        const K = lerpKeys(renderTod);
        // light: clamp elevation so shadows stay sane
        if (isDay) {
          const le = Math.max(sunElev, 0.10);
          _lightDir.set(Math.cos(le) * Math.cos(az), Math.sin(le), Math.cos(le) * Math.sin(az));
        } else {
          const le = Math.max(mEl, 0.3);
          _lightDir.set(Math.cos(le) * Math.cos(mAz), Math.sin(le), Math.cos(le) * Math.sin(mAz));
        }
        // weather has its say in the light
        const wst = W.weather ? W.weather.state : 'clear';
        let wMul = wst === 'overcast' ? 0.72 : wst === 'rain' ? 0.55 : wst === 'storm' ? 0.45 : wst === 'snow' ? 0.62 : 1;
        if (wst === 'storm') {
          if (!W._flash && Math.random() < 0.006) W._flash = nowSec + 0.13;
          if (W._flash) { if (nowSec < W._flash) wMul = 2.3; else W._flash = 0; }
        }
        if (performance.now() < (W.eclipseUntil || 0)) wMul *= 0.13;
        const grey = clamp01(1 - Math.min(wMul, 1)) * 0.72;
        SH.uDry.value += ((W.drought ? 0.85 : 0) - SH.uDry.value) * 0.02;
        SH.uWet.value += (((wst === 'rain' || wst === 'storm') ? 0.55 : 0) - SH.uWet.value) * 0.03;

        if (W.sceneTint && W.sceneTint.w > 0) {
          W.sceneTint.w -= dt * 0.15; // fade out over ~6 seconds
          K.sun.r = lerp(K.sun.r, W.sceneTint.r, W.sceneTint.w);
          K.sun.g = lerp(K.sun.g, W.sceneTint.g, W.sceneTint.w);
          K.sun.b = lerp(K.sun.b, W.sceneTint.b, W.sceneTint.w);
        }

        sunLight.color.setRGB(K.sun.r, K.sun.g, K.sun.b);
        sunLight.intensity = K.sunI * wMul;
        sunLight.position.copy(CAM.focus).addScaledVector(_lightDir, 2800);
        sunLight.position.y += 100;
        sunLight.target.position.copy(CAM.focus);
        sunLight.target.updateMatrixWorld();
        const R = CAM.radius;
        const wantShadow = R < 1650 && degradeStep < 3 && shadowsOn;
        if (sunLight.castShadow !== wantShadow) sunLight.castShadow = wantShadow;
        if (wantShadow) {
          const ext = clamp(R * 1.6, 140, 1600);
          const sc = sunLight.shadow.camera;
          if (Math.abs(sc.right - ext) > ext * 0.15) {
            sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
            sc.updateProjectionMatrix();
          }
        }
        hemiLight.color.setRGB(K.hemiS.r, K.hemiS.g, K.hemiS.b);
        hemiLight.groundColor.setRGB(K.hemiG.r, K.hemiG.g, K.hemiG.b);
        hemiLight.intensity = (K.hemiI + 0.06) * (0.62 + 0.38 * Math.min(wMul, 1));
        if (W.fillLight) {
          W.fillLight.color.setRGB(K.hemiS.r, K.hemiS.g, K.hemiS.b);
          W.fillLight.intensity = K.hemiI * 0.55;
          W.fillLight.position.copy(CAM.focus).addScaledVector(_lightDir, -1800);
          W.fillLight.position.y = CAM.focus.y + 1400;
          W.fillLight.target.position.copy(CAM.focus);
          W.fillLight.target.updateMatrixWorld();
        }
        const fogFar = clamp(4200 + R * 2.3, 5200, 10800) * (1 - 0.20 * sw[3]) * ((wst === 'rain' || wst === 'storm') ? 0.72 : wst === 'snow' ? 0.8 : 1);
        const fogNear = 500 + R * 0.6;
        scene.fog.color.setRGB(K.fog.r, K.fog.g, K.fog.b);
        scene.fog.near = fogNear; scene.fog.far = fogFar;
        renderer.setClearColor(scene.fog.color);
        WATERU.uFogCol.value.copy(scene.fog.color);
        WATERU.uFogNear.value = fogNear; WATERU.uFogFar.value = fogFar;
        WATERU.uSunDir.value.copy(_sunDir);
        WATERU.uSunCol.value.setRGB(K.sun.r, K.sun.g, K.sun.b);
        skyU.uZen.value.setRGB(lerp(K.zen.r, 0.5, grey), lerp(K.zen.g, 0.52, grey), lerp(K.zen.b, 0.55, grey));
        skyU.uHor.value.setRGB(lerp(K.hor.r, 0.62, grey), lerp(K.hor.g, 0.63, grey), lerp(K.hor.b, 0.64, grey));
        if (W.clock.day < (W.redMoonUntil || -1)) skyU.uMoonTint.value.setRGB(1, 0.3, 0.26);
        else skyU.uMoonTint.value.setRGB(0.92, 0.94, 1.0);
        skyU.uSunDir.value.copy(_sunDir);
        skyU.uSunCol.value.setRGB(K.sun.r, K.sun.g, K.sun.b);
        skyU.uMoonDir.value.copy(_moonDir).normalize();
        skyU.uNight.value = night;
        skyU.uTime.value = nowSec;
      }

      /* =======================================================================
         UI
         ======================================================================= */
      let uiHidden = false, statsOn = false, lastDateStr = '';
      function setSpeed(i) {
        W.clock.speed = i;
        document.querySelectorAll('#speeds button').forEach(b => b.classList.toggle('on', +b.dataset.s === i));
      }
      let lastRunSpeed = 2;
      function togglePause() {
        if (W.clock.speed === 0) setSpeed(lastRunSpeed || 2);
        else { lastRunSpeed = W.clock.speed; setSpeed(0); }
      }
      function toggleUI() {
        uiHidden = !uiHidden;
        for (const id of ['hud', 'drawer', 'drawerHandle', 'chron', 'inspector'])
          document.getElementById(id).style.display = uiHidden ? 'none' : '';
      }
      function updateHUD() {
        const day = W.clock.day;
        const y = Math.floor(day / 360) + 1;
        const ds = Math.floor((day % 360) / 90);
        const dn = Math.floor(day % 90) + 1;
        const str = GLYPHS[ds] + ' ' + ord(dn) + ' of ' + SEASONS[ds] + ' · Year ' + y;
        if (str !== lastDateStr) {
          document.getElementById('dateTxt').textContent = str;
          lastDateStr = str;
          if (W.realmPop !== undefined) {
            document.getElementById('treasTxt').innerHTML = '<b>' + fmt(Math.round(Math.max(0, W.treasury))) + '</b> gold';
            document.getElementById('popTxt').innerHTML = '<b>' + fmt(Math.round(W.realmPop)) + '</b> souls';
            document.getElementById('manaTxt').innerHTML = '<b>' + Math.floor(W.mana || 0) + '</b> faith';
          }
          if (W.pol) updateWarStrip();
        }
        const sw = document.getElementById('scrubberWrap');
        if (sw) {
          if (W.clock.speed === 0 && W.checkpoints && W.checkpoints.length > 0) {
            sw.style.opacity = 1; sw.style.pointerEvents = 'auto';
            const ts = document.getElementById('timeScrubber');
            ts.min = W.checkpoints[0].day;
            ts.max = W.checkpoints[W.checkpoints.length - 1].day;
            if (document.activeElement !== ts) ts.value = W.clock.day;
          } else {
            sw.style.opacity = 0; sw.style.pointerEvents = 'none';
          }
        }
      }
      function flash(msg) {
        const f = document.getElementById('flash');
        f.textContent = msg; f.style.opacity = 1;
        setTimeout(() => { f.style.opacity = 0; }, 1600);
      }
      function initUI() {
        document.querySelectorAll('#speeds button').forEach(b => {
          b.addEventListener('click', () => setSpeed(+b.dataset.s));
        });
        const ts = document.getElementById('timeScrubber');
        if (ts) {
          ts.addEventListener('change', e => {
            const targetDay = parseFloat(e.target.value);
            if (targetDay > 0) loadCheckpoint(targetDay);
          });
        }
        document.getElementById('btnReforge').addEventListener('click', () => {
          const s = document.getElementById('seedIn').value.trim() || String(Math.floor(Math.random() * 9000000) + 1000000);
          history.replaceState(null, '', '#s=' + encodeURIComponent(s));
          forgeWorld(s);
        });
        document.getElementById('btnLink').addEventListener('click', async () => {
          const url = location.href.split('#')[0] + '#s=' + encodeURIComponent(W.seed);
          try { await navigator.clipboard.writeText(url); flash('đã sao chép ✦'); }
          catch (e) { window.prompt('Copy this link:', url); }
        });
        document.getElementById('btnLabels').addEventListener('click', () => { labelsOn = !labelsOn; });
        document.getElementById('btnHideUI').addEventListener('click', toggleUI);
        document.getElementById('btnStats').addEventListener('click', () => { statsOn = !statsOn; document.getElementById('stats').style.display = statsOn ? 'block' : 'none'; });
        window.addEventListener('hashchange', () => {
          const m = location.hash.match(/s=([^&]+)/);
          const s = m ? decodeURIComponent(m[1]) : null;
          if (s && W && s !== W.seed) { document.getElementById('seedIn').value = s; forgeWorld(s); }
        });

        const saveOfflineState = () => {
          if (typeof W !== 'undefined' && W && W.seed) {
            localStorage.setItem('annals_save', JSON.stringify({
              seed: W.seed,
              day: W.clock.day,
              timestamp: Date.now()
            }));
            // Cloud save
            if (typeof _saveWorldToCloud === 'function') _saveWorldToCloud();
          }
        };
        window.addEventListener('beforeunload', saveOfflineState);
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) saveOfflineState();
        });

        // drawer
        const drawer = document.getElementById('drawer'), handle = document.getElementById('drawerHandle');
        handle.addEventListener('click', () => { drawer.classList.remove('hidden'); handle.classList.add('hidden'); });
        document.getElementById('drawerFold').addEventListener('click', () => { drawer.classList.add('hidden'); handle.classList.remove('hidden'); });
        document.querySelectorAll('#drawerTabs button[data-t]').forEach(b => {
          b.addEventListener('click', () => {
            document.querySelectorAll('#drawerTabs button[data-t]').forEach(x => x.classList.toggle('on', x === b));
            ['rates', 'acts', 'houses', 'world', 'arch'].forEach(t2 => {
              const el2 = document.getElementById('tab-' + t2);
              if (el2) el2.classList.toggle('hidden', b.dataset.t !== t2);
            });
            if (b.dataset.t === 'houses') { housesDirty(); renderHousesPanel(); }
            if (b.dataset.t === 'arch') renderArchPanel();
          });
        });
        document.querySelectorAll('#drawer input[type=range]').forEach(r => {
          const upd = () => {
            const k = r.dataset.r;
            const span = document.querySelector('#drawer .sval[data-v="' + k + '"]');
            if (span) span.textContent = k === 'tax' ? r.value + '%' : '×' + (0.25 * Math.pow(16, +r.value)).toFixed(2);
            if (W && W.rates) readRates();
          };
          r.addEventListener('input', upd);
          upd();
        });
        // chronicle
        document.getElementById('btnExport').addEventListener('click', exportChronicle);
        document.getElementById('btnBallad').addEventListener('click', generateBallad);
        document.getElementById('chronToggle').addEventListener('click', () => {
          const c = document.getElementById('chron');
          c.classList.toggle('folded');
          document.getElementById('chronToggle').textContent = c.classList.contains('folded') ? '▸' : '▾';
        });
        // pocket-sized screens start with the chronicle folded so the realm shows
        if (innerWidth <= 760) {
          document.getElementById('chron').classList.add('folded');
          document.getElementById('chronToggle').textContent = '▸';
        }
        document.getElementById('inspector').addEventListener('click', e => {
          if (e.target.classList.contains('x')) { hideInspector(); return; }
          const nid = e.target.dataset ? e.target.dataset.nid : null;
          if (nid) { const n = notable(+nid); if (n) inspectNotable(n); }
        });
        // chronicle filter chips
        document.querySelectorAll('#chronChips button').forEach(b => {
          b.addEventListener('click', () => {
            document.querySelectorAll('#chronChips button').forEach(x => x.classList.toggle('on', x === b));
            document.getElementById('chronScroll').setAttribute('data-f', b.dataset.f);
          });
        });
        // acts — some strike at once, some ask for a place on the map
        const AIM_ACTS = ['plague', 'fire', 'quake', 'bandits', 'found', 'raze', 'university', 'arena'];
        document.querySelectorAll('#tab-acts [data-act]').forEach(b => {
          b.addEventListener('click', () => {
            if (!W || !W.sceneReady) return;
            const act = b.dataset.act;
            if (AIM_ACTS.indexOf(act) >= 0) {
              if (!tryChargeMana(act, true)) return;
              W.pendingAct = act;
              document.body.classList.add('aiming');
              flash('hãy chọn một địa điểm trên bản đồ (Esc để hủy)');
            } else runAct(act);
          });
        });
        // myth dial
        document.querySelectorAll('.mythrow button').forEach(b => {
          b.addEventListener('click', () => {
            document.querySelectorAll('.mythrow button').forEach(x => x.classList.toggle('on', x === b));
            if (W && W.rates) W.rates.myth = +b.dataset.myth;
          });
        });
        // overlays
        document.querySelectorAll('#overlayRow button').forEach(b => {
          b.addEventListener('click', () => { if (W && W.sceneReady) setOverlay(b.dataset.ov); });
        });
        document.getElementById('btnWatch').addEventListener('click', () => { if (W && W.sceneReady) setWatch(true); });
        document.getElementById('btnDirector').addEventListener('click', () => setDirector(!directorOn));
        document.getElementById('icoWatch').addEventListener('click', () => { if (W && W.sceneReady) setWatch(!watchMode); });
        document.getElementById('icoDirector').addEventListener('click', () => setDirector(!directorOn));
        document.getElementById('icoOverlay').addEventListener('click', () => {
          document.getElementById('ovMenu').classList.toggle('hidden');
        });
        document.getElementById('btnCharts').addEventListener('click', () => setCharts(document.getElementById('graphsBox').classList.contains('hidden')));
        document.querySelectorAll('#chronChips [data-f]').forEach(b => b.addEventListener('click', () => setCharts(false)));
        document.getElementById('monTxt').addEventListener('click', () => {
          if (W && W.pol) { const n = notable(W.pol.monarch); if (n) inspectNotable(n); }
        });
        document.getElementById('btnExitWitness').addEventListener('click', endWitness);
        document.getElementById('warStrip').addEventListener('click', () => {
          if (W && W.armies && W.armies.length) {
            const a = W.armies.find(x => x.state === 'fight') || W.armies.find(x => x.state === 'siege') || W.armies[0];
            flyTo(a.mesh.position.x, a.mesh.position.z, 300);
          }
        });
      }
      function exportChronicle() {
        if (!W || !W.chron) return;
        let txt = 'THE ANNALS OF ' + W.realmName.toUpperCase() + '\r\nseed ' + W.seed + '\r\n';
        W.chron.forEach(e => {
          if (e.cls === 'year') txt += '\r\n== ' + e.text + ' ==\r\n';
          else txt += '[' + dateStr(e.day) + '] ' + e.text + '\r\n';
        });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
        a.download = 'annals-of-' + W.realmName.toLowerCase() + '.txt';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        flash('Đã xuất tệp 📜');
      }

      function generateBallad() {
        if (!W || !W.chron) return;
        const years = Math.floor(W.clock.day / 360);
        const R = W.rng.hist;
        const name = W.realmName;
        const dCount = W.dragon ? (W.dragon.state !== 'sleeping' ? 1 : 0) : 0;
        let lines = [
          `Từ thuở sơ khai sương mù giăng lối,`,
          `Vương quốc ${name} trỗi dậy huy hoàng.`,
          `Trải qua ${years} năm dòng đời trôi dạt,`,
          `Máu đổ, ngai vàng, và những giấc mộng hoang.`
        ];
        if (W.pol.war) lines.push(`Ngọn lửa chiến tranh thiêu rụi kinh thành,`, `Anh em tương tàn, gươm giáo khua vang.`);
        if (dCount) lines.push(`Rồng thiêng thức giấc thét gầm vọng vang,`, `Cánh che khuất nhật, rực cháy nhân gian.`);
        if (W.climate && W.climate.phase === 'ice_age') lines.push(`Mùa đông vĩnh cửu phủ mờ sương giá,`, `Dân đen than khóc dưới lớp tuyết tàn.`);
        else if (W.climate && W.climate.phase === 'golden') lines.push(`Mùa màng vàng rực tiếng cười ca hát,`, `Thịnh vượng ngập tràn khắp chốn nhân gian.`);
        lines.push(`Lịch sử chìm vào những vần thơ cũ,`, `Hạt giống nảy mầm đón nắng ban mai.`);

        let txt = '=== BẢN TRƯỜNG CA ' + name.toUpperCase() + ' ===\n\n' + lines.join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
        a.download = 'ballad-of-' + name.toLowerCase() + '.txt';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        flash('Đã hát khúc Trường Ca 🎵');
      }

      // ---------- inspector ----------
      const ARCH_NAMES = ['House', 'Longhouse', 'Shop', 'Smithy', 'Mill', 'Granary', 'Tavern', 'Temple', 'Warehouse', 'Watchtower', 'Wall', 'Keep', 'University', 'Arena'];
      const TIER_ADJ = ['', 'Wattle ', 'Timber ', 'Stone '];
      function hideInspector() {
        document.getElementById('inspector').style.display = 'none';
        if (W) W.inspAgent = null;
      }
      function showInspector(html) {
        const el = document.getElementById('inspector');
        el.classList.remove('wide');
        el.innerHTML = html;
        el.style.display = 'block';
      }
      function inspRow(k, v) { return '<div class="irow"><span class="k">' + k + '</span><span>' + v + '</span></div>'; }
      function inspectSettlement(s) {
        let goods = '<div class="goods">';
        GOODS.forEach(g => { goods += '<div class="irow"><span class="k">' + G_NAME[g] + '</span><span>' + fmt(Math.round(s.stores[g])) + '</span></div>'; });
        goods += '</div>';
        showInspector(
          '<div class="ih"><span class="nm">' + s.name + '</span><span class="kd">' + s.kind + '</span><span class="x">✕</span></div><hr>' +
          inspRow('Souls', fmt(Math.round(s.pop))) +
          inspRow('Prosperity', Math.round(s.prosperity * 100) + '%') +
          inspRow('Unrest', Math.round(s.unrest)) +
          inspRow('Bread for', Math.round(daysOfFood(s)) + ' days' + (s.hunger > 0.3 ? ' — hungry' : '')) +
          (s.wall ? inspRow('Walls', 'stone, gated') : '') +
          inspRow('Roofs', s.buildings.length) +
          '<hr>' + goods);
      }
      function inspectBuilding(b, s) {
        const grand = b.t === ARCH.KEEP || b.t === ARCH.TEMPLE || b.t === ARCH.TOWER || b.t === ARCH.UNIVERSITY || b.t === ARCH.ARENA;
        const nm = (grand ? '' : TIER_ADJ[b.tier]) + ARCH_NAMES[b.t];
        let rows = inspRow('In', s.name);
        if (b.t === ARCH.GRANARY) rows += inspRow('Holds', fmt(Math.round(s.stores.grain)) + ' grain (town stores)');
        else if (b.t === ARCH.WAREHOUSE) rows += inspRow('Holds', 'trade goods of ' + s.name);
        else if (b.t === ARCH.KEEP) rows += inspRow('Seat of', 'the crown of ' + W.realmName);
        else if (b.t === ARCH.UNIVERSITY) rows += inspRow('Function', 'A center of knowledge and learning');
        else if (b.t === ARCH.ARENA) rows += inspRow('Function', 'A grand stadium for games and tournaments');
        else if (!grand) rows += inspRow('Household', Math.max(2, Math.round(s.pop / Math.max(1, s.buildings.length))) + ' souls');
        showInspector(
          '<div class="ih"><span class="nm">' + nm + '</span><span class="kd">tier ' + b.tier + '</span><span class="x">✕</span></div><hr>' + rows);
      }
      function inspectAgent(a) {
        W.inspAgent = a;
        const eta = Math.max(0, (a.departDay + a.route.dist / a.speed) - W.clock.day);
        showInspector(
          '<div class="ih"><span class="nm">' + (a.kind === 'cog' ? 'Cog' : 'Mule train') + '</span><span class="kd">' + (a.kind === 'cog' ? 'coastal trader' : 'road trader') + '</span><span class="x">✕</span></div><hr>' +
          inspRow('Cargo', Math.round(a.qty) + ' ' + G_NAME[a.good]) +
          inspRow('Route', a.src.name + ' → ' + a.dst.name) +
          inspRow('Worth', '~' + fmt(Math.round(a.qty * priceOf(a.dst, a.good))) + ' marks') +
          inspRow('Arrives', eta < 0.5 ? 'soon' : 'in ' + Math.ceil(eta) + ' days') +
          '<div class="ibtns"><button class="ubtn" onclick="ANNALS.followInspected()">Follow</button></div>');
      }
      function doPick(cx, cy) {
        if (!W || !W.sceneReady) return;
        if (W.pendingAct) {
          const act = W.pendingAct;
          W.pendingAct = null;
          document.body.classList.remove('aiming');
          const hit = groundHit(cx, cy);
          if (hit) execActAt(act, hit);
          return;
        }
        let best = null, bd = 26;
        for (const a of [...W.agents, ...(W.armies || [])]) {
          _lv.copy(a.mesh.position).project(camera);
          if (_lv.z > 1 || _lv.z < -1) continue;
          const px = (_lv.x + 1) / 2 * innerWidth, py = (1 - _lv.y) / 2 * innerHeight;
          const d = Math.hypot(px - cx, py - cy);
          if (d < bd) { bd = d; best = a; }
        }
        if (best) { if (best.kind === 'army') inspectArmy(best); else inspectAgent(best); return; }
        const hit = groundHit(cx, cy);
        if (!hit) { hideInspector(); return; }
        let bB = null, bD = 9, bS = null;
        for (const s of W.settlements) {
          if (dist2d(hit.x, hit.z, s.x, s.z) > s.R + 60) continue;
          for (const b of s.buildings) {
            const d = dist2d(hit.x, hit.z, b.x, b.z);
            if (d < bD) { bD = d; bB = b; bS = s; }
          }
        }
        if (bB) { inspectBuilding(bB, bS); return; }
        let cB = null, cD = 14;
        for (const c of (W.cairns || [])) {
          const d = dist2d(hit.x, hit.z, c.x, c.z);
          if (d < cD) { cD = d; cB = c; }
        }
        if (cB) {
          showInspector('<div class="ih"><span class="nm">A cairn</span><span class="kd">memorial</span><span class="x">✕</span></div><hr>' +
            inspRow('Raised for', cB.name) + inspRow('In the year', Math.floor(cB.day / 360) + 1));
          return;
        }
        for (const camp of (W.banditCamps || [])) {
          if (dist2d(hit.x, hit.z, camp.x, camp.z) < 24) {
            showInspector('<div class="ih"><span class="nm">A bandit camp</span><span class="kd">lawless</span><span class="x">✕</span></div><hr>' +
              inspRow('Strength', Math.round(camp.strength) + ' men') + inspRow('Raids', camp.ambushes));
            return;
          }
        }
        for (const lm of (W.landmarks || [])) {
          if (dist2d(hit.x, hit.z, lm.x, lm.z) < (lm.kind === 'monastery' ? 34 : 16)) {
            const kd = { shrine: 'wayside piety', windmill: 'industry', monastery: 'cloistered', hermitage: 'solitude', starstone: 'fallen from heaven' }[lm.kind];
            showInspector('<div class="ih"><span class="nm">' + lm.name + '</span><span class="kd">' + kd + '</span><span class="x">✕</span></div><hr>' +
              inspRow('Raised in the year', Math.floor(lm.day / 360) + 1) +
              inspRow('Nearest town', nearestSettlement(lm.x, lm.z).s.name));
            return;
          }
        }
        if (W.dragon && W.dragon.mesh && W.dragon.mesh.visible && dist2d(hit.x, hit.z, W.dragon.mesh.position.x, W.dragon.mesh.position.z) < 260) {
          showInspector('<div class="ih"><span class="nm">' + W.dragon.name + '</span><span class="kd">dragon</span><span class="x">✕</span></div><hr>' +
            inspRow('Mood', W.dragon.state === 'raiding' ? 'incendiary' : 'proprietary') +
            inspRow('Hoard', fmt(Math.round(W.dragon.hoard)) + ' marks'));
          return;
        }
        for (const s of W.settlements) {
          if (dist2d(hit.x, hit.z, s.x, s.z) < s.R * 1.02) { inspectSettlement(s); return; }
        }
        CAM.follow = null;
        hideInspector();
      }

      /* ---------- crown UI: territory, monarch chip, houses panel, notables ---------- */
      let territoryOn = false, housesDirtyFlag = true;
      function housesDirty() { housesDirtyFlag = true; }
      function ownerColor(o) { return o === -1 ? '#c9a227' : (W.houses && W.houses[o]) ? W.houses[o].colA : '#999180'; }
      function buildTerritory() {
        // one draped overlay; regions are painted, not stamped, so borders are organic
        const seg = 96;
        const geo = new THREE.PlaneGeometry(W_SIZE, W_SIZE, seg, seg);
        geo.rotateX(-Math.PI / 2);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) pos.setY(i, hAt(pos.getX(i), pos.getZ(i)) + 2.2);
        W.terrCanvas = document.createElement('canvas');
        W.terrCanvas.width = W.terrCanvas.height = 256;
        W.terrTex = new THREE.CanvasTexture(W.terrCanvas);
        const mat = new THREE.MeshBasicMaterial({
          map: W.terrTex, transparent: true, fog: false,
          depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5
        });
        W.terrMesh = new THREE.Mesh(geo, mat);
        W.terrMesh.renderOrder = 6;
        W.terrMesh.visible = territoryOn;
        W.terrMesh.frustumCulled = false;
        scene.add(W.terrMesh);
        paintTerritory();
      }
      function paintTerritory() {
        if (!W.terrCanvas) return;
        const S = 256, g = W.terrCanvas.getContext('2d');
        const img = g.createImageData(S, S);
        const owners = new Int16Array(S * S).fill(-9);
        const strength = new Float32Array(S * S);
        const sets = W.settlements.map(s => ({
          x: s.x, z: s.z,
          o: s.owner === undefined ? -1 : s.owner,
          rad: s.R * 2.3 + Math.sqrt(Math.max(0, s.pop)) * 9
        }));
        const mask = new Float32Array(S * S);
        for (let ty = 0; ty < S; ty++) {
          const wz = (ty / (S - 1) - 0.5) * W_SIZE;
          for (let tx = 0; tx < S; tx++) {
            const wx = (tx / (S - 1) - 0.5) * W_SIZE;
            // every yard of the realm answers to somebody — nearest domain claims it
            let bo = -9, bd = 1e9;
            for (const s of sets) {
              const dn = Math.hypot(wx - s.x, wz - s.z) / s.rad;
              if (dn < bd) { bd = dn; bo = s.o; }
            }
            const i = ty * S + tx;
            owners[i] = bo;
            strength[i] = clamp01(1.1 - bd * 0.42);
            // …except the open sea, the bare peaks, and the darkness at the rim
            const gi = idx(Math.round(worldToGrid(clamp(wx, -2999, 2999))), Math.round(worldToGrid(clamp(wz, -2999, 2999))));
            let m = 1;
            if (W.waterMask[gi] === 3) m = 0.12;
            else if (W.H[gi] > 600) m = 0.25;
            m *= 1 - smooth((Math.max(Math.abs(wx), Math.abs(wz)) - 2740) / 260);
            mask[i] = m;
          }
        }
        for (let ty = 0; ty < S; ty++) for (let tx = 0; tx < S; tx++) {
          const i = ty * S + tx, o = owners[i];
          let r = 0, gc = 0, b = 0, a = 0;
          if (o !== -9 && mask[i] > 0.02) {
            const col = ownerColor(o);
            r = parseInt(col.slice(1, 3), 16); gc = parseInt(col.slice(3, 5), 16); b = parseInt(col.slice(5, 7), 16);
            a = (26 + strength[i] * 82) * mask[i];
            const oR = tx < S - 1 ? owners[i + 1] : o;
            const oD = ty < S - 1 ? owners[i + S] : o;
            if (oR !== o || oD !== o) { a = 215 * mask[i]; r = (r * 0.5) | 0; gc = (gc * 0.5) | 0; b = (b * 0.5) | 0; }
            a = Math.round(a);
          }
          const p = i * 4;
          img.data[p] = r; img.data[p + 1] = gc; img.data[p + 2] = b; img.data[p + 3] = a;
        }
        g.putImageData(img, 0, 0);
        W.terrTex.needsUpdate = true;
      }
      function updateTerritoryDisc() { W.terrDirty = true; }   // ownership changed somewhere
      function paintOverlay(mode) {
        if (!W.terrCanvas) return;
        if (!mode || mode === 'territory') { paintTerritory(); return; }
        const S = 256, g = W.terrCanvas.getContext('2d');
        g.clearRect(0, 0, S, S);
        if (mode === 'trade') {
          g.lineCap = 'round';
          const toT = v => (v / W_SIZE + 0.5) * S;
          W.routeVolume.forEach((v, k) => {
            const rt = W.routes.get(k) || (W.seaRoutes && W.seaRoutes.get(k));
            if (!rt || v < 0.6) return;
            g.strokeStyle = 'rgba(122,84,22,0.85)';
            g.lineWidth = clamp(0.6 + v * 0.1, 0.6, 5);
            g.beginPath();
            rt.pts.forEach((p, i) => i ? g.lineTo(toT(p.x), toT(p.z)) : g.moveTo(toT(p.x), toT(p.z)));
            g.stroke();
          });
          W.terrTex.needsUpdate = true;
          return;
        }
        const img = g.createImageData(S, S);
        const sets = W.settlements.map(s => ({
          x: s.x, z: s.z,
          rad: s.R * 2.3 + Math.sqrt(Math.max(0, s.pop)) * 9,
          v: mode === 'prosperity' ? s.prosperity : mode === 'plague' ? (s.inf || 0) :
            mode === 'pop' ? clamp01(Math.log(1 + s.pop) / Math.log(6000)) : s.unrest / 100
        }));
        for (let ty = 0; ty < S; ty++) {
          const wz = (ty / (S - 1) - 0.5) * W_SIZE;
          for (let tx = 0; tx < S; tx++) {
            const wx = (tx / (S - 1) - 0.5) * W_SIZE;
            let bs2 = null, bd = 1e9;
            for (const s of sets) { const dn = Math.hypot(wx - s.x, wz - s.z) / s.rad; if (dn < bd) { bd = dn; bs2 = s; } }
            const p = (ty * S + tx) * 4;
            if (!bs2) { img.data[p + 3] = 0; continue; }
            let a;
            if (mode === 'pop') {
              // ink-density map: darker amber where more souls crowd
              const v = clamp01(bs2.v);
              img.data[p] = Math.round(64 + v * 140);
              img.data[p + 1] = Math.round(46 + v * 84);
              img.data[p + 2] = 22;
              a = 8 + clamp01(1.1 - bd * 0.42) * (24 + 120 * v);
            } else {
              const bad = mode === 'prosperity' ? 1 - clamp01(bs2.v) : clamp01(bs2.v);
              img.data[p] = Math.round(55 + bad * 170);
              img.data[p + 1] = Math.round(150 - bad * 115);
              img.data[p + 2] = 42;
              a = 18 + clamp01(1.1 - bd * 0.42) * 82;
              if (mode === 'plague' && bad < 0.02) a *= 0.15;
            }
            a *= 1 - smooth((Math.max(Math.abs(wx), Math.abs(wz)) - 2740) / 260);
            img.data[p + 3] = Math.round(a);
          }
        }
        g.putImageData(img, 0, 0);
        W.terrTex.needsUpdate = true;
      }
      function setOverlay(mode) {
        W.overlayMode = mode || '';
        territoryOn = W.overlayMode === 'territory';
        if (W.terrMesh) W.terrMesh.visible = !!W.overlayMode;
        if (W.overlayMode) { paintOverlay(W.overlayMode); W.lastTerrMs = performance.now(); }
        document.querySelectorAll('#overlayRow button').forEach(b => b.classList.toggle('on', (b.dataset.ov || '') === W.overlayMode));
        const ovIco = document.getElementById('icoOverlay');
        if (ovIco) ovIco.classList.toggle('on', !!W.overlayMode);
        housesDirty();
      }
      function setTerritory(on) { setOverlay(on ? 'territory' : ''); }
      /* ---------- the realm in lines: the Charts view ---------- */
      function setCharts(on) {
        const box = document.getElementById('graphsBox'), scroll = document.getElementById('chronScroll');
        const btn = document.getElementById('btnCharts');
        box.classList.toggle('hidden', !on);
        scroll.style.display = on ? 'none' : '';
        if (btn) btn.classList.toggle('on', on);
        if (on) drawGraphs();
      }
      function drawGraphs() {
        const cv = document.getElementById('graphsCv');
        if (!cv || !W || !W.series) return;
        const dpr = window.devicePixelRatio || 1;
        const w = cv.clientWidth || 300, h = 472;
        cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
        const g = cv.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        const S2 = W.series;
        W._graphDay = W.dayTicked;
        if (S2.length < 4) {
          g.fillStyle = '#6b5c49'; g.font = 'italic 13px Georgia';
          g.fillText('The annals are young. Give it a season or two.', 10, 40);
          return;
        }
        const x0 = 40, x1 = w - 10;
        const d0 = S2[0].d, d1 = S2[S2.length - 1].d;
        const X = d => x0 + (d - d0) / (d1 - d0 + 1) * (x1 - x0);
        const plots = [
          { t: 'Souls', get: p => p.pop, col: '#2b2119', fmt: v => fmt(Math.round(v)) },
          { t: 'Treasury', get: p => p.gold, col: '#8a6d1c', fmt: v => fmt(Math.round(v)) },
          { t: 'Prosperity', get: p => p.pros, col: '#3f6633', fmt: v => v.toFixed(2), fix: [0, 1] }
        ];
        const ph = 140, gap = 8;
        plots.forEach((pl, pi) => {
          const ty = 12 + pi * (ph + gap), by = ty + ph - 18;
          // eras wash the paper: crimson for war, violet for plague
          const band = (test, col) => {
            let run = null;
            for (let i = 0; i < S2.length; i++) {
              const on = test(S2[i]);
              if (on && run === null) run = S2[i].d;
              if ((!on || i === S2.length - 1) && run !== null) {
                g.fillStyle = col;
                g.fillRect(X(run), ty + 10, Math.max(2, X(S2[i].d) - X(run)), by - ty - 10);
                run = null;
              }
            }
          };
          band(p => p.war, 'rgba(139,26,26,0.11)');
          band(p => p.pl, 'rgba(74,42,92,0.11)');
          let lo = pl.fix ? pl.fix[0] : Infinity, hi = pl.fix ? pl.fix[1] : -Infinity;
          if (!pl.fix) S2.forEach(p => { const v = pl.get(p); if (v < lo) lo = v; if (v > hi) hi = v; });
          if (hi <= lo) hi = lo + 1;
          const Y = v => by - (v - lo) / (hi - lo) * (by - ty - 14);
          // baseline + year ticks
          g.strokeStyle = 'rgba(43,33,25,0.4)'; g.lineWidth = 1;
          g.beginPath(); g.moveTo(x0, by + 0.5); g.lineTo(x1, by + 0.5); g.stroke();
          const yr0 = Math.ceil(d0 / 360), yr1 = Math.max(yr0, Math.floor(d1 / 360));
          const stepY = Math.max(1, Math.round((yr1 - yr0) / 5) || 1);
          g.font = '10px Georgia'; g.textAlign = 'center';
          for (let y2 = yr0; y2 <= yr1; y2 += stepY) {
            const xx = X(y2 * 360);
            g.strokeStyle = 'rgba(43,33,25,0.10)';
            g.beginPath(); g.moveTo(xx, ty + 10); g.lineTo(xx, by); g.stroke();
            g.fillStyle = '#6b5c49';
            g.fillText('Y' + y2, xx, by + 11);
          }
          // the line itself
          g.strokeStyle = pl.col; g.lineWidth = 1.6;
          g.beginPath();
          S2.forEach((p, i) => { const xx = X(p.d), yy = Y(pl.get(p)); i ? g.lineTo(xx, yy) : g.moveTo(xx, yy); });
          g.stroke();
          // labels: title, scale, latest value
          g.textAlign = 'left'; g.font = 'small-caps 600 12px Georgia'; g.fillStyle = '#2b2119';
          g.fillText(pl.t, x0, ty + 6);
          g.font = '9.5px Georgia'; g.fillStyle = '#6b5c49'; g.textAlign = 'right';
          g.fillText(pl.fmt(hi), x0 - 4, ty + 16);
          g.fillText(pl.fmt(lo), x0 - 4, by + 2);
          g.font = 'bold 11px Georgia'; g.fillStyle = pl.col;
          g.fillText(pl.fmt(pl.get(S2[S2.length - 1])), x1, ty + 6);
          g.textAlign = 'left';
        });
        g.font = 'italic 10px Georgia';
        g.fillStyle = 'rgba(139,26,26,0.75)'; g.fillText('▮ war', x0, h - 6);
        g.fillStyle = 'rgba(74,42,92,0.75)'; g.fillText('▮ plague', x0 + 38, h - 6);
      }
      function refreshGraphs() {
        const box = document.getElementById('graphsBox');
        if (!box || box.classList.contains('hidden')) return;
        if (W.dayTicked - (W._graphDay || 0) >= 15) drawGraphs();
      }

      /* ---------- the auto-director & watch mode ---------- */
      const DIR = { shot: null, until: 0, cool: {}, phase: 0 };
      let watchMode = false, directorOn = true;
      function setDirector(on) {
        directorOn = on;
        const b = document.getElementById('btnDirector');
        if (b) b.textContent = 'Director: ' + (on ? 'on' : 'off');
        const ico = document.getElementById('icoDirector');
        if (ico) ico.classList.toggle('on', on);
        if (!on && !watchMode && DIR.shot) { DIR.shot = null; hideBeatCard(); }
      }
      function flyToQuiet(x, z, alt) {
        CAM.focusT.set(clamp(x, -2850, 2850), 0, clamp(z, -2850, 2850));
        if (alt) CAM.tT = tFromAlt(alt);
        CAM.intro = false;
      }
      function showBeatCard(dateS, text) {
        document.getElementById('beatDate').textContent = dateS;
        document.getElementById('beatText').innerHTML = text;
        document.getElementById('beatCard').style.display = 'block';
      }
      function hideBeatCard() { document.getElementById('beatCard').style.display = 'none'; }
      function setWatch(on) {
        watchMode = on;
        uiHidden = on;
        ['hud', 'drawer', 'drawerHandle', 'chron', 'inspector', 'stats', 'warStrip'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.style.display = on ? 'none' : '';
        });
        document.getElementById('watchDate').style.display = on ? 'block' : 'none';
        const ico = document.getElementById('icoWatch');
        if (ico) ico.classList.toggle('on', on);
        if (!on) { hideBeatCard(); DIR.shot = null; updateWarStrip(); }
        syncCamFrame();
      }
      function directorFrame(nowMs, dt) {
        if (!W || !W.sceneReady) return;
        if (watchMode) document.getElementById('watchDate').textContent = lastDateStr;
        const idleFor = nowMs - CAM.lastInput;
        const active = nowMs < (DIR.suppressUntil || 0) ? false
          : watchMode ? idleFor > 3000 : (directorOn && idleFor > 22000);
        if (!active) {
          if (DIR.shot) {
            DIR.shot = null; hideBeatCard();
            if (CAM.follow && CAM.follow.directorHeld) CAM.follow = null;
            const v = document.getElementById('vignette'); if (v) v.classList.remove('cinematic');
          }
          syncCamFrame();
          return;
        }
        const day = W.clock.day;
        let best = null;
        for (const b of W.beats) {
          if (b.consumed || day - b.day > 8) continue;
          if (nowMs < (DIR.cool[b.cls] || 0)) continue;
          if (!best || b.pri > best.pri) best = b;
        }
        const cur = DIR.shot;
        if (best && (!cur || nowMs >= DIR.until || best.pri > (cur.pri || 0))) {
          best.consumed = true;
          DIR.cool[best.cls] = nowMs + 30000;
          DIR.shot = best; DIR.phase = 0;
          DIR.until = nowMs + (best.pri >= 9 ? 20000 : best.pri >= 6 ? 15000 : 11000);
          CAM.follow = null;
          if (best.pri >= 8) {
            W.slowMoUntil = nowMs + 8000;
            flyToQuiet(best.x, best.z, 280);
            const v = document.getElementById('vignette'); if (v) v.classList.add('cinematic');
            if (best.cls === 'fate' && best.text.includes('Fire')) W.sceneTint = { r: 1.4, g: 0.6, b: 0.4, w: 1 };
            else if (best.cls === 'fate' && best.text.includes('Plague')) W.sceneTint = { r: 0.6, g: 0.8, b: 0.7, w: 1 };
            else if (best.cls === 'fate' && best.text.includes('shook')) W.sceneTint = { r: 0.8, g: 0.7, b: 0.6, w: 1 };
            else if (best.cls === 'myth') W.sceneTint = { r: 0.8, g: 0.6, b: 1.2, w: 1 };
            else if (best.cls === 'saga') W.sceneTint = { r: 1.4, g: 1.2, b: 0.7, w: 1 };
            else W.sceneTint = { r: 1.1, g: 1.0, b: 0.8, w: 1 };
          } else {
            flyToQuiet(best.x, best.z, best.pri >= 6 ? 430 : 760);
            W.sceneTint = null;
            const v = document.getElementById('vignette'); if (v) v.classList.remove('cinematic');
          }
          showBeatCard(best.cls === 'saga' ? '' : dateStr(best.day), best.text);
        } else if (!cur || nowMs >= DIR.until) {
          DIR.until = nowMs + 15000;
          DIR.phase = 0;
          const v = document.getElementById('vignette'); if (v) v.classList.remove('cinematic');
          if (Math.random() < 0.3 && W.agents.length) {
            const a = W.agents[(Math.random() * W.agents.length) | 0];
            a.directorHeld = true;
            CAM.follow = a;
            DIR.shot = { pri: 0, idle: true };
            if (CAM.tT > tFromAlt(220)) CAM.tT = tFromAlt(220);
            showBeatCard(lastDateStr, 'On the road with a train of ' + G_NAME[a.good] + ', ' + a.src.name + ' to ' + a.dst.name + '.');
          } else {
            CAM.follow = null;
            const s = W.settlements[(Math.random() * W.settlements.length) | 0];
            DIR.shot = { pri: 0, idle: true };
            flyToQuiet(s.x, s.z, 560 + Math.random() * 320);
            showBeatCard(lastDateStr, s.name + ', in ' + SEASONS[Math.floor((day % 360) / 90)].toLowerCase() + '.');
          }
        }
        // the shot breathes: slow orbit, then a gentle push-in
        CAM.yawT += dt * 0.05;
        if (DIR.shot && !DIR.shot.idle && DIR.phase === 0 && nowMs > DIR.until - 8000) {
          DIR.phase = 1;
          CAM.tT = Math.max(0.26, CAM.tT - 0.09);
        }
        syncCamFrame();
      }
      // a gold frame around the view whenever someone else holds the camera
      function syncCamFrame() {
        const framed = watchMode || !!DIR.shot;
        if (framed === DIR.framed) return;
        DIR.framed = framed;
        const cf = document.getElementById('camFrame');
        if (cf) cf.style.display = framed ? 'block' : 'none';
        const ic = document.getElementById('icoDirector');
        if (ic) ic.classList.toggle('live', !!DIR.shot && !watchMode);
        const iw = document.getElementById('icoWatch');
        if (iw) iw.classList.toggle('live', watchMode);
      }
      /* ---------- acts ---------- */
      const ACT_COSTS = {
        'plague': 50, 'fire': 30, 'flood': 40, 'drought': 50, 'quake': 80,
        'dragon': 100, 'bandits': 20, 'assassinate': 50, 'contest': 30, 'marriage': 15,
        'bless': 10, 'comet': 60, 'found': 10, 'gold': 40, 'raze': 5, 'university': 40, 'arena': 40
      };
      function tryChargeMana(name, checkOnly = false) {
        const cost = ACT_COSTS[name] || 0;
        if (W.mana < cost) { flash('Không đủ đức tin! Yêu cầu ' + cost); return false; }
        if (!checkOnly) W.mana -= cost;
        return true;
      }
      function runAct(name) {
        if (!tryChargeMana(name)) return;
        const day = W.dayTicked;
        if (name === 'assassinate') actAssassinate();
        else if (name === 'contest') actContest();
        else if (name === 'marriage') arrangeMarriage(true);
        else if (name === 'gold') { W.treasury += 5000; chron('crown', 'Hoàng gia vừa được ban tặng 5,000 đồng vàng bởi một thế lực tốt nhất là đừng nên đặt câu hỏi.', null, null); }
        else if (name === 'flood') startFlood(day);
        else if (name === 'drought') { if (!W.drought) startDrought(day); }
        else if (name === 'comet') sendComet(day);
        else if (name === 'bless') {
          W.blessNext = true;
          W.pol.legitimacy = clamp(W.pol.legitimacy + 3, 0, 100);
          chron('crown', 'Đại Tư Tế đã làm phép ban phước cho các cánh đồng bằng một buổi lễ lớn; hoàng gia phải trả tiền cho số hương liệu.', W.settlements[0].x, W.settlements[0].z, 3);
        }
        else if (name === 'dragon') {
          if (!W.rates.myth) chron('flavor', 'Con người dũng cảm leo lên đỉnh núi và chỉ tìm thấy đá cùng những cơn gió vô tình.', W.peak.x, W.peak.z);
          else if (W.dragon.dead) chron('flavor', 'Ngọn núi trống rỗng; vị chủ nhân của nó đã chết. Và số vàng, người ta ghi nhận, chẳng bao giờ được tìm thấy nữa.', W.peak.x, W.peak.z);
          else wakeDragon(day);
        }
      }
      function execActAt(name, p) {
        const day = W.dayTicked;
        const near = nearestSettlement(p.x, p.z).s;
        if (name === 'plague' && near) infect(near, day, 'It came, men whisper, by no natural road');
        else if (name === 'fire' && near && near.buildings.length) {
          let bb = null, bd = 1e9;
          near.buildings.forEach(b => { const d = dist2d(p.x, p.z, b.x, b.z); if (d < bd) { bd = d; bb = b; } });
          igniteFire(near, 'no honest cause that any could name', day, bb);
        }
        else if (name === 'quake') earthquake(day, p.x, p.z);
        else if (name === 'bandits') spawnBanditCamp(day, p);
        else if (name === 'found') { if (!foundVillage(day, { x: p.x, z: p.z, act: true })) flash('người khảo sát từ chối vùng đất này'); }
        else if (name === 'raze') {
          let bs = null, bb = null, bd = 16;
          W.settlements.forEach(s => s.buildings.forEach(b => { const d = dist2d(p.x, p.z, b.x, b.z); if (d < bd) { bd = d; bb = b; bs = s; } }));
          if (bb) {
            bs.buildings.splice(bs.buildings.indexOf(bb), 1);
            bs.ruins.push({ x: bb.x, z: bb.z, ry: bb.ry, day });
            W.rebuildQueue.add(bs);
            chron('fate', 'Một công trình ở ' + bs.name + ' đã bị kéo sập theo lệnh của hoàng gia. Không có lý do nào được đưa ra, tạo nên hàng tá lời đồn đại.', bb.x, bb.z, 4);
          } else flash('không có gì để phá hủy ở đây');
        }
        else if (name === 'university' || name === 'arena') {
          const near = nearestSettlement(p.x, p.z).s;
          if (near) {
            const t = name === 'university' ? ARCH.UNIVERSITY : ARCH.ARENA;
            near.buildings.push({ t, x: p.x, z: p.z, ry: rr(W.rng.gen, 0, 6.28), tier: 3, sc: 1 });
            W.rebuildQueue.add(near);
            const bname = name === 'university' ? 'Một trường đại học lớn' : 'Một đấu trường vĩ đại';
            chron('fate', `${bname} đã được xây dựng bên ngoài ${near.name} theo sắc lệnh của hoàng gia.`, p.x, p.z, 4);
          } else { flash('quá xa để tới bất kỳ thị trấn nào'); success = false; }
        }
        if (success) tryChargeMana(name);
      }
      const ROMAN = ['', '', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
      function updateMonarchChip() {
        const el = document.getElementById('monTxt');
        if (!el || !W || !W.pol) return;
        const n = notable(W.pol.monarch);
        if (!n) { el.innerHTML = ''; return; }
        const cnt = W.nameCounts[n.given] || 1;
        el.innerHTML = '<img src="' + W.crownSigil.url + '" style="width:15px;height:15px;vertical-align:-3px;border-radius:2px"> <b>' +
          (n.sex === 'm' ? 'Vua ' : 'Nữ Hoàng ') + n.given + (cnt > 1 ? ' đệ ' + (ROMAN[cnt] || cnt) : '') + '</b>' +
          (W.pol.regency ? ' <span style="font-style:italic">(nhiếp chính)</span>' : '');
      }
      function renderHousesPanel() {
        const el = document.getElementById('tab-houses');
        if (!el || el.classList.contains('hidden') || !W || !W.houses) return;
        if (!housesDirtyFlag) return;
        housesDirtyFlag = false;
        const mon = notable(W.pol.monarch);
        let html = '<div class="hp-mon"><img src="' + W.crownSigil.url + '"><div><b>' + (mon ? monarchTitle(mon) : '—') + '</b><br>' +
          '<span class="hp-sub">legitimacy ' + Math.round(W.pol.legitimacy) + (W.pol.war ? ' · AT WAR' : '') + '</span></div></div>';
        const heirs = mon ? livingChildren(mon) : [];
        html += '<div class="hp-sub" style="margin:5px 0 8px">Succession: ' +
          (heirs.length ? heirs.slice(0, 3).map(h2 => h2.given + ' (' + Math.floor(h2.age) + ')').join(' → ') : '<i>none of the blood</i>') + '</div>';
        // living houses, plus only the most recently fallen
        const exiled = W.houses.map((h, i) => ({ h, i })).filter(o => o.h.exiled).slice(-2);
        const shown = W.houses.map((h, i) => ({ h, i })).filter(o => !o.h.exiled).concat(exiled);
        shown.forEach(o => {
          const h = o.h, i = o.i;
          const head = notable(h.head);
          html += '<div class="hrow' + (h.exiled ? ' exiled' : '') + '" data-h="' + i + '"><img src="' + h.url + '">' +
            '<div class="hmid"><b>House ' + h.name + '</b><br><span class="hp-sub">' +
            (h.exiled ? (h.ascended ? 'its blood wears the crown' : 'struck from the rolls') : (head ? nName(head) : '—') + ' · ' + h.seat.name + ' · might ' + fmt(mightOf(i))) + '</span>' +
            (h.exiled ? '' : '<div class="lbar"><div style="width:' + Math.round(h.loyalty) + '%"></div></div>') +
            '</div></div>';
        });
        html += '<div class="drow" style="margin-top:9px"><button class="ubtn" id="btnTerr">' + (territoryOn ? 'Hide' : 'Show') + ' territories (T)</button></div>';
        el.innerHTML = html;
        const bt = document.getElementById('btnTerr');
        if (bt) bt.addEventListener('click', () => setTerritory(!territoryOn));
        el.querySelectorAll('.hrow').forEach(row => row.addEventListener('click', () => {
          const h = W.houses[+row.dataset.h];
          const head = h && notable(h.head);
          if (head) inspectNotable(head);
        }));
      }
      function nLink(n) {
        return '<span class="tn" data-nid="' + n.id + '">' + nName(n) + (n.alive ? '' : ' †') + '</span>';
      }
      function inspectNotable(n) {
        W.inspNotable = n;
        const h = n.house;
        const sp = n.spouse ? notable(n.spouse) : null;
        const kids = W.notables.filter(k => k.parent === n.id).sort((a, b) => b.age - a.age);
        const par = n.parent ? notable(n.parent) : null;
        const sig = h === -1 ? W.crownSigil.url : (h >= 0 ? W.houses[h].url : null);
        showInspector(
          '<div class="ih">' + (sig ? '<img src="' + sig + '" style="width:22px;height:22px;border-radius:2px">' : '') +
          '<span class="nm">' + (n.role === 'monarch' ? monarchTitle(n) : nName(n)) + '</span>' +
          '<span class="kd">' + (n.alive ? '' : '† ') + (n.role || (h === -1 ? 'of the blood royal' : h >= 0 ? 'of House ' + W.houses[h].name : 'of the court')) + '</span><span class="x">✕</span></div><hr>' +
          inspRow('Age', Math.floor(n.age)) +
          inspRow('Nature', n.traits.join(', ')) +
          (par ? inspRow('Child of', nLink(par)) : '') +
          (sp ? inspRow('Wed to', nLink(sp)) : '') +
          (kids.length ? inspRow('Issue', kids.map(nLink).join(', ')) : '') +
          (n.role === 'monarch' ? inspRow('Legitimacy', Math.round(W.pol.legitimacy)) : '') +
          '<div class="ibtns" id="insp-btns"><button class="ubtn" onclick="ANNALS.lineageInspected()">Lineage</button>' +
          (n.alive ? '<button class="ubtn" onclick="startWitness(' + n.id + ')">👁 Theo chân</button>' : '') +
          (n.alive ? '<button class="ubtn" onclick="ANNALS.openWhisperMenu(' + n.id + ')">💬 Thì thầm</button>' : '') +
          '</div>');
      }

      function startWitness(nid) {
        const n = notable(nid);
        if (!n || !n.alive) return;
        W.witnessTarget = nid;
        hideInspector();
        setWatch(true);
        document.getElementById('witnessUI').classList.remove('hidden');
        document.getElementById('speechBubble').classList.remove('hidden');
        document.getElementById('speechBubble').innerHTML = '<i>(đang suy nghĩ...)</i>';
        spawnWitnessProxy(n);
        flash('Đang theo chân ' + nName(n));
      }

      function endWitness() {
        W.witnessTarget = null;
        if (W.witnessProxy && !W.witnessProxy.isArmy) {
          scene.remove(W.witnessProxy);
        }
        W.witnessProxy = null;
        document.getElementById('witnessUI').classList.add('hidden');
        document.getElementById('speechBubble').classList.add('hidden');
        flash('Đã thoát nhập vai');
      }

      function spawnWitnessProxy(n) {
        if (W.witnessProxy && !W.witnessProxy.isArmy) scene.remove(W.witnessProxy);

        const a = (W.armies || []).find(x => x.commander === n.id);
        if (a) {
          W.witnessProxy = a.mesh;
          W.witnessProxy.isArmy = true;
          W.witnessProxy.n = n;
          return;
        }

        let s = W.houses[n.house] ? W.settlements[W.houses[n.house].seat] : W.settlements[0];
        if (!s) s = W.settlements[0];

        const geo = new THREE.BoxGeometry(0.8, 1.8, 0.8);
        const color = n.role === 'monarch' ? 0xffcc00 : (n.role === 'high priest' ? 0xffffff : 0xcc9966);
        const mat = new THREE.MeshLambertMaterial({ color });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(s.x + rr(W.rng.gen, -10, 10), hAt(s.x, s.z) + 0.9, s.z + rr(W.rng.gen, -10, 10));
        mesh.castShadow = true;
        scene.add(mesh);

        W.witnessProxy = mesh;
        W.witnessProxy.s = s;
        W.witnessProxy.tx = mesh.position.x;
        W.witnessProxy.tz = mesh.position.z;
        W.witnessProxy.nextMove = performance.now();
        W.witnessProxy.n = n;
        W.witnessProxy.nextThought = performance.now() + 2000;
      }

      function generateWitnessThought(n) {
        const R = W.rng.gen;
        const thoughts = [];
        if (W.pol.war) thoughts.push('Chiến tranh... hi vọng nơi này được an toàn.', 'Không biết khi nào hòa bình mới lập lại.');
        if (W.climate && W.climate.phase === 'ice_age') thoughts.push('Trời lạnh quá, củi sắp hết rồi.', 'Mùa đông năm nay thật khắc nghiệt.');
        else if (W.climate && W.climate.phase === 'drought') thoughts.push('Nóng cháy da cháy thịt, lúa khô héo cả.', 'Cầu thần linh ban cho một cơn mưa.');

        if (n.role === 'monarch') {
          if (W.pol.unrest > 50) thoughts.push('Lũ dân đen lại làm loạn, thật đau đầu.', 'Có lẽ phải tăng thêm quân đồn trú.');
          else thoughts.push('Vương quốc đang thanh bình, ta thật vĩ đại.', 'Kho bạc dạo này có vẻ vơi đi.');
        } else if (n.role === 'high priest') {
          thoughts.push('Nguyện thần linh che chở cho những con chiên lạc lối.', 'Đức tin của bá tánh dạo này dường như phai nhạt.');
        } else if (W.houses[n.house]) {
          thoughts.push(`Gia tộc ${W.houses[n.house].name} sẽ trường tồn.`, 'Ta phải tìm cách mở rộng quyền lực cho gia tộc.');
        } else {
          thoughts.push('Hôm nay giá lúa mì lại tăng rồi.', 'Mong sao ngày mai trời yên biển lặng.', 'Nghe nói ở Vương đô dạo này nhiều biến động lắm.');
        }

        return pick(R, thoughts);
      }

      function rootOf(n) {
        let r = n, g = 0;
        while (r.parent && g++ < 8) {
          const p = notable(r.parent);
          if (!p) break;
          r = p;
        }
        return r;
      }
      function lineageHTML(root) {
        let out = '', count = 0;
        function rec(n, depth) {
          if (count > 46 || depth > 5) return;
          count++;
          const sp = n.spouse ? notable(n.spouse) : null;
          out += '<div class="tl" style="padding-left:' + (depth * 13) + 'px">' +
            (depth ? '└ ' : '') + nLink(n) +
            ((n.wasMonarch || n.role === 'monarch') ? ' <span class="crn">♔</span>' : '') +
            ' <span class="ts">' + (n.alive ? '(' + Math.floor(n.age) + ')' : '†' + Math.floor(n.age)) + '</span>' +
            (sp ? ' <span class="ts">⚭</span> ' + nLink(sp) : '') +
            '</div>';
          W.notables.filter(k => k.parent === n.id).sort((x, y) => y.age - x.age).forEach(k => rec(k, depth + 1));
        }
        rec(root, 0);
        if (count > 46) out += '<div class="tl ts">…and others of the line.</div>';
        return out;
      }
      function showLineage(n) {
        const root = rootOf(n);
        showInspector(
          '<div class="ih"><span class="nm">The line of ' + root.given + (root.house >= 0 ? ' ' + W.houses[root.house].name : '') + '</span>' +
          '<span class="kd">lineage</span><span class="x">✕</span></div><hr>' +
          '<div class="tree">' + lineageHTML(root) + '</div>');
        document.getElementById('inspector').classList.add('wide');
      }
      function inspectArmy(a) {
        W.inspAgent = a;
        const cmdr = notable(a.commander);
        showInspector(
          '<div class="ih"><span class="nm">' + (a.side === 'crown' ? 'Host of the Crown' : 'Host of ' + houseName(a.hi)) + '</span>' +
          '<span class="kd">' + a.state + '</span><span class="x">✕</span></div><hr>' +
          inspRow('Strength', fmt(Math.round(a.strength)) + ' men') +
          inspRow('Morale', Math.round(a.morale * 100) + '%') +
          (cmdr ? inspRow('Commander', nName(cmdr)) : '') +
          (a.target ? inspRow('Marching on', a.target.name) : '') +
          '<div class="ibtns"><button class="ubtn" onclick="ANNALS.followInspected()">Follow</button></div>');
      }

      /* =======================================================================
         FORGE & MAIN LOOP
         ======================================================================= */
      const raf2 = () => window.__fastForge ? Promise.resolve() : new Promise(r => {
        let done = false;
        const fin = () => { if (!done) { done = true; r(); } };
        requestAnimationFrame(() => requestAnimationFrame(fin));
        setTimeout(fin, 90);   // rAF never fires in hidden tabs — don't let the forge hang
      });
      const wait = ms => window.__fastForge ? Promise.resolve() : new Promise(r => setTimeout(r, ms));
      function addStep(label) {
        const d = document.createElement('div');
        d.innerHTML = '<span class="pen">✒</span>' + label;
        document.getElementById('steps').appendChild(d);
      }
      function disposeScene() {
        if (!scene) return;
        const geos = new Set(), mats = new Set();
        scene.traverse(o => {
          if (o === skyMesh) return;   // the sky dome survives reforges — never dispose it
          if (o.geometry && !o.geometry.userData.keep) geos.add(o.geometry);
          if (o.material && o.material !== MAT.world && o.material !== MAT.road) mats.add(o.material);
        });
        geos.forEach(g => g.dispose());
        mats.forEach(m => { if (m.dispose) m.dispose(); });
        scene = null;
      }
      function countBuildings() {
        let n = 0; W.settlements.forEach(s => n += s.buildings.length); return n;
      }
      let forging = false;
      async function forgeWorld(seed) {
        if (forging) return;
        forging = true;
        try {
          const lo = document.getElementById('loading');
          lo.classList.remove('hidden'); lo.style.opacity = 1;
          document.getElementById('steps').innerHTML = '';
          document.getElementById('loadTitle').innerHTML = '<span class="orn">✥</span>The Annals<span class="orn">✥</span>';
          window.__annalsReady = false; ANNALS.ready = false;
          await raf2();
          NAME.used.clear(); ARCH_CACHE.clear();
          disposeScene();
          W = {
            seed, seedNum: xmur3(seed)(),
            rng: { gen: makeStream(seed + ':gen'), det: makeStream(seed + ':det'), amb: makeStream(seed + ':amb'), lang: makeStream(seed + ':lang') },
            activeNamesM: [...NAMES_M], activeNamesF: [...NAMES_F], capitalRenamed: false,
            clock: { day: 74.4, speed: 2 },
            labels: [], chunks: [], wheelMeshes: [], mills: [], towers: [], rivers: [], lakes: [], bridges: [], roads: []
          };
          W.noise = makePerlin(W.rng.gen);
          for (const [label, fn] of GEN_STEPS) {
            addStep(label);
            await raf2();
            fn();
          }
          addStep('Illuminating the manuscript…');
          await raf2();
          scene = new THREE.Scene();
          scene.fog = new THREE.Fog(0xd2d3bb, 900, 6800);
          hemiLight = new THREE.HemisphereLight(0xa3bcd4, 0x6d6d55, 0.62);
          scene.add(hemiLight);
          sunLight = new THREE.DirectionalLight(0xfff4d8, 1.1);
          sunLight.castShadow = true;
          sunLight.shadow.mapSize.set(2048, 2048);
          sunLight.shadow.camera.near = 50;
          sunLight.shadow.camera.far = 7000;
          sunLight.shadow.bias = -0.0005;
          sunLight.shadow.normalBias = 2.0;
          scene.add(sunLight); scene.add(sunLight.target);
          W.fillLight = new THREE.DirectionalLight(0xbfd0e0, 0.3);
          scene.add(W.fillLight); scene.add(W.fillLight.target);
          scene.add(skyMesh);
          buildTerrainMesh();
          await raf2();
          buildWater();
          buildPrecip();
          buildRoads();
          await raf2();
          W.settlements.forEach(buildSettlementMeshes);
          buildWild();
          buildLair();
          buildMills();
          await raf2();
          buildFloraMeshes();
          buildLabels();
          buildTerritory();
          const nm = 'The Annals of ' + W.realmName;
          document.getElementById('loadTitle').innerHTML = '<span class="orn">✥</span>' + nm + '<span class="orn">✥</span>';
          document.getElementById('titleTxt').textContent = nm;
          document.getElementById('seedIn').value = seed;
          document.title = nm;
          addStep('Here begins the chronicle.');
          initEconomy();
          agentTemplates();
          buildAmbient();
          updateMonarchChip();
          assignChronicler();
          housesDirty();
          const cap = W.settlements[0];
          CAM.focus.set(cap.x, 0, cap.z); CAM.focusT.copy(CAM.focus);
          CAM.yaw = CAM.yawT = rr(W.rng.amb, 0, 6.28);
          CAM.pitchOff = CAM.pitchOffT = 0;
          CAM.t = 0.97; CAM.tT = 0.66; CAM.intro = true;
          CAM.lastInput = performance.now();
          renderTod = 0.34;
          setSpeed(2);
          lastDateStr = '';
          CAM.follow = null;
          hideInspector();
          chron('year', T.year(Math.floor(W.clock.day / 360) + 1));
          chron('realm', T.opening(), cap.x, cap.z);

          // ═══ Cloud / Local state restore ═══
          let _cloudData = window._loadingCloudData || null;
          if (!_cloudData && typeof FB !== 'undefined' && FB.user && !window._firebaseNotConfigured) {
            try { _cloudData = await FB.loadWorld(seed); } catch (e) { console.warn('[FB] load:', e); }
          }
          if (_cloudData && _cloudData.stateJson) {
            try {
              let stStr = _cloudData.stateJson;
              if (_cloudData.isCompressed) {
                 stStr = LZString.decompressFromBase64(stStr) || stStr;
              }
              const st = JSON.parse(stStr);
              if (st.clockDay) W.clock.day = st.clockDay;
              if (st.dayTicked) W.dayTicked = st.dayTicked;
              if (st.rng) {
                if (st.rng.gen) W.rng.gen.setState(st.rng.gen);
                if (st.rng.hist && W.rng.hist) W.rng.hist.setState(st.rng.hist);
                if (st.rng.amb) W.rng.amb.setState(st.rng.amb);
                if (st.rng.det) W.rng.det.setState(st.rng.det);
                if (st.rng.lang) W.rng.lang.setState(st.rng.lang);
                if (st.rng.whisper && W.rng.whisper) W.rng.whisper.setState(st.rng.whisper);
              }
              if (st.activeNamesM) W.activeNamesM = [...st.activeNamesM];
              if (st.activeNamesF) W.activeNamesF = [...st.activeNamesF];
              W.capitalRenamed = st.capitalRenamed || false;
              W.playerActions = st.playerActions || [];
              if (st.treasury !== undefined) W.treasury = st.treasury;
              if (st.mana !== undefined) W.mana = st.mana;
              if (st.realmPop !== undefined) W.realmPop = st.realmPop;
              if (st.chroniclerId !== undefined) W.chroniclerId = st.chroniclerId;
              if (st.pol) W.pol = JSON.parse(JSON.stringify(st.pol));
              if (st.houses) W.houses = JSON.parse(JSON.stringify(st.houses));
              if (st.notables) W.notables = JSON.parse(JSON.stringify(st.notables));
              if (st.factions) W.factions = JSON.parse(JSON.stringify(st.factions));
              if (st.climate) W.climate = JSON.parse(JSON.stringify(st.climate));
              if (st.foreignPowers) W.foreignPowers = JSON.parse(JSON.stringify(st.foreignPowers));
              if (st.relics) W.relics = JSON.parse(JSON.stringify(st.relics));
              if (st.battlefields) W.battlefields = JSON.parse(JSON.stringify(st.battlefields));
              if (st.narrative) W.narrative = JSON.parse(JSON.stringify(st.narrative));
              if (st.settlements && W.settlements) {
                st.settlements.forEach((bs, i) => {
                  if (!W.settlements[i]) return;
                  const s = W.settlements[i];
                  if (bs.pop !== undefined) s.pop = bs.pop;
                  if (bs.unrest !== undefined) s.unrest = bs.unrest;
                  if (bs.owner !== undefined) s.owner = bs.owner;
                  s.fear = bs.fear || 0;
                  if (bs.origName) s.origName = bs.origName;
                  if (bs.name) s.name = bs.name;
                  if (bs.nameHistory) s.nameHistory = JSON.parse(JSON.stringify(bs.nameHistory));
                  s.nameLockedUntil = bs.nameLockedUntil || 0;
                  s.mutations = bs.mutations || 0;
                  if (bs.buildings) s.buildings = JSON.parse(JSON.stringify(bs.buildings));
                  if (bs.memory) s.memory = JSON.parse(JSON.stringify(bs.memory));
                  if (bs.ruins) s.ruins = JSON.parse(JSON.stringify(bs.ruins));
                });
              }
              W.agents = []; W.armies = [];
              W.settlements.forEach(s => buildSettlementMeshes(s));
              // Restore chronicle
              if (_cloudData.chronicleJson) {
                try {
                  let chStr = _cloudData.chronicleJson;
                  if (_cloudData.isCompressed) {
                     chStr = LZString.decompressFromBase64(chStr) || chStr;
                  }
                  const entries = JSON.parse(chStr);
                  const sc = document.getElementById('chronScroll');
                  if (sc && entries.length) {
                    sc.innerHTML = '';
                    entries.forEach(e => {
                      const el = document.createElement('div');
                      el.className = 'ce ' + (e.cls || '');
                      el.innerHTML = (e.cls === 'year' ? '' : '<span class="d">' + dateStr(e.day) + '</span>') + e.text;
                      sc.appendChild(el);
                    });
                  }
                } catch (ce) { }
              }
              if (typeof showSyncStatus === 'function') showSyncStatus('☁️ Đã tải từ cloud ✓');
              console.log('[ANNALS] Restored from cloud: day=' + W.clock.day);
            } catch (e) { console.error('[ANNALS] Cloud restore error:', e); }
          } else {
            // Fallback: localStorage offline progress
            const saved = localStorage.getItem('annals_save');
            if (saved) {
              try {
                const data = JSON.parse(saved);
                if (data.seed === seed && data.timestamp) {
                  const hours = (Date.now() - data.timestamp) / 3600000;
                  let simDays = Math.floor(hours * 30);
                  if (simDays > 5) {
                    if (simDays > 720) {
                      if (confirm(`Đã vắng mặt khá lâu! Mô phỏng fast-forward offline có thể mất vài giây.\nTiếp tục tiến trình offline?`)) {
                        simDays = Math.min(simDays, 3600);
                      } else { simDays = 0; }
                    }
                    if (simDays > 0) {
                      const sc = document.getElementById('chronScroll');
                      if (sc) {
                        const el = document.createElement('div');
                        el.className = 'ce flavor';
                        el.innerHTML = `<span class="d">${dateStr(W.clock.day)}</span>Trong lúc bạn vắng mặt, thế giới đã tự mô phỏng thêm ${simDays} ngày...`;
                        sc.appendChild(el);
                      }
                      for (let d = 0; d < simDays; d++) simAdvance(1);
                    }
                  }
                }
              } catch (e) { }
            }
          }
          window._loadingCloudData = null;

          W.sceneReady = true;
          // Start cloud auto-save
          if (typeof _startCloudAutoSave === 'function') _startCloudAutoSave();
          const _bsc = document.getElementById('btnSaveCloud');
          if (_bsc) _bsc.onclick = () => { if (typeof _saveWorldToCloud === 'function') _saveWorldToCloud(); };
          await wait(1000);
          lo.style.opacity = 0;
          setTimeout(() => lo.classList.add('hidden'), 1300);
          window.__annalsReady = true; ANNALS.ready = true;
          console.log('[ANNALS] seed=' + seed + ' realm=' + W.realmName + ' settlements=' + W.settlements.length +
            ' buildings=' + countBuildings() + ' trees=' + (W.flora.dec.length + W.flora.pine.length) +
            ' rivers=' + W.rivers.length + ' lakes=' + W.lakes.length + ' coast=' + W.hasCoast);
        } catch (err) {
          console.error(err);
          fatal((err && err.stack) ? err.stack : String(err));
        } finally {
          forging = false;
        }
      }

      const _frust = new THREE.Frustum(), _pm = new THREE.Matrix4();
      function updateLOD() {
        _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        _frust.setFromProjectionMatrix(_pm);
        for (const ch of W.chunks) ch.visible = _frust.intersectsSphere(ch.userData.sphere);
        for (const s of W.settlements) {
          const d = camera.position.distanceTo(_lv.set(s.x, s.y, s.z));
          if (s.meshHi.visible && d > 2400) { s.meshHi.visible = false; s.meshLo.visible = true; }
          else if (!s.meshHi.visible && d < 2200) { s.meshHi.visible = true; s.meshLo.visible = false; }
        }
      }
      let prevMs = performance.now(), frameN = 0;
      function tick(dt, nowMs) {
        const sp = SPEEDS[W.clock.speed];
        const isSlowMo = W.slowMoUntil && nowMs < W.slowMoUntil;
        const effectiveSp = isSlowMo ? Math.min(sp, 0.2) : sp;
        simAdvance(effectiveSp * dt);
        // the light keeps its own slow, steady time at every sim speed: one ambient
        // day ≈ 5 real minutes, and the nights pass quickly
        const nightNow = SH.uNightG.value > 0.45;
        renderTod = (renderTod + (dt / 300) * (nightNow ? 2.9 : 1)) % 1;
        updateAgents();
        if (W.armies) updateArmies();
        if (W.rebuildQueue && W.rebuildQueue.size && nowMs - (W.lastRebuildMs || 0) > 700) {
          const s = W.rebuildQueue.values().next().value;
          W.rebuildQueue.delete(s);
          buildSettlementMeshes(s);
          W.lastRebuildMs = nowMs;
        }
        if (W.roadsDirty && nowMs - (W.lastRoadsMs || 0) > 2500) {
          W.roadsDirty = false;
          W.lastRoadsMs = nowMs;
          buildRoads();
        }
        if (W.overlayMode && (W.terrDirty || W.overlayMode !== 'territory') &&
          nowMs - (W.lastTerrMs || 0) > (W.terrDirty ? 1200 : 4500)) {
          W.terrDirty = false;
          W.lastTerrMs = nowMs;
          paintOverlay(W.overlayMode);
        }
        if (W.riverDirty && nowMs - (W.lastRiverMs || 0) > 1500) {
          W.riverDirty = false;
          W.lastRiverMs = nowMs;
          rebuildRivers();
        }
        updateFx();
        precipFrame(dt);
        ambientFrame(dt, nowMs);
        dragonFrame(nowMs);
        cometFrame(nowMs);
        directorFrame(nowMs, dt);
        if (W.witnessTarget) tickWitness(nowMs);
        updateCamera(dt, nowMs);
        updateSkyAndLight(nowMs / 1000);
        WATERU.uTime.value = (nowMs / 1000) % 3600;
        SH.uTimeG.value = (nowMs / 1000) % 3600;
        updateLOD();
        for (const wm of W.wheelMeshes) wm.rotation.x += dt * (sp > 0 ? 1.1 : 0.35);
        updateLabels();
        updateHUD();
        refreshGraphs();
        renderer.render(scene, camera);
      }
      function frame(nowMs) {
        requestAnimationFrame(frame);
        const dt = Math.min(0.05, (nowMs - prevMs) / 1000);
        prevMs = nowMs;
        if (!W || !W.sceneReady || !scene) return;
        frameN++;
        tick(dt, nowMs);
        if (frameN % 30 === 0) renderHousesPanel();
        // fps + graceful degradation
        fpsAvg = lerp(fpsAvg, 1 / Math.max(dt, 1e-4), 0.04);
        degradeTimer += dt;
        if (degradeTimer > 5 && frameN > 300) {
          degradeTimer = 0;
          if (fpsAvg < 42 && degradeStep === 0) { degradeStep = 1; renderer.setPixelRatio(1); console.log('[ANNALS] degrade: pixelRatio → 1'); }
          else if (fpsAvg < 42 && degradeStep === 1) { degradeStep = 2; W.terrainMesh.castShadow = false; console.log('[ANNALS] degrade: terrain shadows off'); }
          else if (fpsAvg < 42 && degradeStep === 2) { degradeStep = 3; console.log('[ANNALS] degrade: shadows off'); }
        }
        if (statsOn && frameN % 20 === 0) {
          document.getElementById('stats').textContent =
            (fpsAvg | 0) + ' fps · ' + renderer.info.render.calls + ' calls · ' +
            (renderer.info.render.triangles / 1e6).toFixed(1) + 'M tris · ' + sp + ' d/s';
        }
      }

      // ---------- archaeology ----------
      function generateClinicalTruth(arc) {
        const nNameId = (id) => { const n = notable(id); return n ? nName(n) : 'Unknown'; };
        const yrs = Math.max(1, Math.round((arc.endDay - arc.startDay) / 360));
        let text = '';

        if (arc.motif === 'vengeance') {
          text = `Năm ${Math.floor(arc.startDay / 360) + 1}: ${nNameId(arc.actors[0])} ám sát ${nNameId(arc.actors[1])}. ` +
            `Năm ${Math.floor(arc.endDay / 360) + 1}: ${nNameId(arc.actors[2])} ám sát ${nNameId(arc.actors[0])}. ` +
            `Khoảng cách: ${yrs} năm. Hành vi trả thù cá nhân.`;
        } else if (arc.motif === 'fulfilled_prophecy') {
          const tgtName = arc.events[0].type === 'plague' ? W.settlements[arc.events[0].settlements[0]].name :
            arc.events[0].type === 'war_start' ? 'Gia Tộc ' + houseName(arc.events[0].houses[0]) :
              nName(notable(arc.actors[1]));
          text = `Năm ${Math.floor(arc.startDay / 360) + 1}: Nhân vật ${nNameId(arc.prophetId)} đưa ra một lời tiên đoán. ` +
            `Năm ${Math.floor(arc.endDay / 360) + 1}: Sự kiện ảnh hưởng đến ${tgtName} xảy ra. ` +
            `Không có bằng chứng về mối liên hệ nhân quả trực tiếp giữa hai sự kiện, ngoài sự trùng hợp về thời điểm.`;
        } else if (arc.motif === 'rise_fall') {
          const isDownfall = arc.events.some(e => e.type === 'kill' || e.type === 'rebel');
          text = `Năm ${Math.floor(arc.startDay / 360) + 1}: ${nNameId(arc.actors[0])} nhậm chức hoặc nắm quyền. ` +
            `Năm ${Math.floor(arc.endDay / 360) + 1}: Sự nghiệp kết thúc. ` +
            (isDownfall ? `Ghi nhận biến cố (ám sát/nổi loạn) dẫn đến kết cục này.` : `Ghi nhận thoái vị hoặc tử vong tự nhiên, duy trì ổn định hệ thống quyền lực.`);
        } else if (arc.motif === 'recurring_doom') {
          const tgtName = W.settlements[arc.settlements[0]].name;
          text = `Năm ${Math.floor(arc.startDay / 360) + 1}: Biến cố cấp địa phương xảy ra tại ${tgtName}. ` +
            `Năm ${Math.floor(arc.endDay / 360) + 1}: Biến cố tương tự lặp lại tại cùng vị trí. ` +
            `Khoảng cách: ${yrs} năm. Hiện tượng phân bố ngẫu nhiên theo xác suất của môi trường.`;
        } else if (arc.motif === 'star_crossed') {
          text = `Năm ${Math.floor(arc.startDay / 360) + 1}: Hôn nhân giữa ${nNameId(arc.actors[0])} và ${nNameId(arc.actors[1])}. ` +
            `Gia tộc hai bên được hệ thống ghi nhận có mức độ trung thành (loyalty) thấp hoặc thù địch cao. ` +
            `Cuộc hôn nhân mang tính chất sáp nhập chính trị cục bộ.`;
        } else if (arc.motif === 'unfinished_oath') {
          text = `Năm ${Math.floor(arc.startDay / 360) + 1}: ${nNameId(arc.actors[0])} ám sát ${nNameId(arc.actors[1])}. ` +
            `Năm ${Math.floor(arc.endDay / 360) + 1}: ${nNameId(arc.actors[0])} tử vong. Không có sự tương tác trả thù nào từ phía hậu duệ của nạn nhân được ghi nhận trước thời điểm tử vong.`;
        } else {
          text = `Ghi chép phân tích bị lỗi hoặc thiếu dữ liệu cho sự kiện này.`;
        }
        return text;
      }

      function renderArchPanel() {
        const wrap = document.getElementById('archWrap');
        if (!wrap || !W || !W.narrative || !W.narrative.completedArcs) return;

        const sagas = W.narrative.completedArcs.filter(a => a.narrated).slice(-50).reverse(); // Mới nhất lên đầu
        if (sagas.length === 0) {
          wrap.innerHTML = `<div style="padding:15px;text-align:center;color:var(--ink-soft);font-style:italic">Chưa có vết tích khảo cổ nào được khai quật.</div>`;
          return;
        }

        let html = '';
        sagas.forEach(arc => {
          const truth = generateClinicalTruth(arc);
          const myth = arc.mythText || "Không có ghi chép lịch sử.";
          html += `
             <div style="background:rgba(0,0,0,0.03);border:1px solid var(--rule);padding:10px;border-radius:3px">
               <div style="font-family:'Times New Roman',serif;font-style:italic;color:#6b5322;margin-bottom:8px;line-height:1.4">
                 <span style="font-weight:bold">📖 Huyền Thoại:</span><br>${myth}
               </div>
               <div style="font-family:monospace;font-size:11px;color:#333;background:rgba(255,255,255,0.5);padding:6px;border-left:3px solid #888">
                 <span style="font-weight:bold;color:#444">🔍 Sự Thật (Báo cáo Duy lý):</span><br>${truth}
               </div>
             </div>
           `;
        });
        wrap.innerHTML = html;
      }

      // ---------- debug / driver API ----------
      window.ANNALS = {
        ready: false,
        get world() { return W; },
        stats() {
          return {
            fps: Math.round(fpsAvg), calls: renderer.info.render.calls, tris: renderer.info.render.triangles,
            buildings: countBuildings(), trees: W.flora ? W.flora.dec.length + W.flora.pine.length : 0, seed: W.seed, realm: W.realmName,
            treasury: Math.round(W.treasury || 0), pop: Math.round(W.realmPop || 0),
            agents: W.agents ? W.agents.length : 0, chron: W.chron ? W.chron.length : 0
          };
        },
        simDays(n) {
          if (!W || !W.sceneReady) return 'not ready';
          simAdvance(n);
          tick(0.0001, performance.now());
          return 'advanced ' + n + ' days to day ' + Math.round(W.clock.day);
        },
        get pol() { return W ? W.pol : null; },
        lineageInspected() { if (W && W.inspNotable) showLineage(W.inspNotable); },
        openWhisperMenu(nid) {
          const btns = document.getElementById('insp-btns');
          if (!btns) return;
          btns.innerHTML = `
              <div style="display:flex;flex-direction:column;gap:5px;width:100%;">
                 <button class="ubtn" onclick="ANNALS.sendWhisper(${nid}, 'ambition')">😈 Gieo rắc Tham Vọng</button>
                 <button class="ubtn" onclick="ANNALS.sendWhisper(${nid}, 'fear')">👻 Gieo rắc Sợ Hãi</button>
                 <button class="ubtn" onclick="ANNALS.sendWhisper(${nid}, 'piety')">👁 Thức tỉnh Tâm Linh</button>
                 <button class="ubtn" onclick="ANNALS.sendWhisper(${nid}, 'malice')">🩸 Kích động Thù Hận</button>
                 <button class="ubtn" onclick="ANNALS.inspectNotable(${nid})">❌ Hủy</button>
              </div>
           `;
        },
        sendWhisper(nid, type) {
          if (!W || !W.sceneReady) return 'not ready';
          const n = W.notables.find(x => x.id === nid);
          if (!n || !n.alive) return;
          if (n.whisperCooldown && W.clock.day < n.whisperCooldown) {
            const yrs = Math.ceil((n.whisperCooldown - W.clock.day) / 360);
            return flash(`Tâm trí của ${n.given} đang đóng kín. Cần chờ ${yrs} năm nữa.`);
          }
          W.playerActions.push({ day: Math.floor(W.clock.day) + 1, targetId: nid, action: 'whisper', type: type, applied: false });
          flash(`Bạn đã gửi một lời thì thầm vào tâm trí của ${n.given}...`);
          hideInspector();
        },
        inspectNotable(nid) {
          const n = W.notables.find(x => x.id === nid);
          if (n) inspectNotable(n);
        },
        watch(on) { setWatch(on === undefined ? !watchMode : !!on); return watchMode; },
        hold(ms) { DIR.suppressUntil = performance.now() + (ms || 60000); CAM.lastInput = performance.now(); return 'held'; },
        fate(name, x, z) {
          if (!W || !W.sceneReady) return 'not ready';
          if (['plague', 'fire', 'quake', 'bandits', 'found', 'raze', 'university', 'arena'].indexOf(name) >= 0 && x !== undefined) execActAt(name, { x, z });
          else runAct(name);
          return 'done';
        },
        act(name) {
          if (!W || !W.sceneReady) return 'not ready';
          if (name === 'assassinate') actAssassinate();
          else if (name === 'contest') actContest();
          else if (name === 'marriage') arrangeMarriage(true);
          else if (name === 'gold') W.treasury += 5000;
          return 'done';
        },
        followInspected() {
          if (W.inspAgent && (W.agents.indexOf(W.inspAgent) >= 0 || (W.armies && W.armies.indexOf(W.inspAgent) >= 0))) {
            CAM.follow = W.inspAgent;
            CAM.intro = false;
            if (CAM.tT > tFromAlt(220)) CAM.tT = tFromAlt(220);
            hideInspector();
          }
        },
        goto(x, z, alt, snap) {
          flyTo(x, z, alt);
          if (snap) { CAM.focus.copy(CAM.focusT); CAM.t = CAM.tT; CAM.intro = false; }
        },
        gotoSettlement(q, alt, snap) {
          const s = typeof q === 'number' ? W.settlements[q] : W.settlements.find(s => s.name === q);
          if (s) this.goto(s.x, s.z, alt || 600, snap);
          return s ? s.name : null;
        },
        yaw(v) { CAM.yawT = v; CAM.yaw = v; },
        pitch(v) { CAM.pitchOffT = v; CAM.pitchOff = v; },
        step(n) { // drive frames manually (testing; works in hidden tabs)
          if (!W || !W.sceneReady || !scene) return 'not ready';
          for (let i = 0; i < (n || 1); i++) tick(1 / 60, performance.now());
          renderHousesPanel();
          return 'stepped';
        },
        tod(f) { renderTod = ((f % 1) + 1) % 1; },
        day(d) { W.clock.day = d; },
        speed(i) { setSpeed(clamp(i, 0, 4)); },
        seed(s) { history.replaceState(null, '', '#s=' + encodeURIComponent(s)); return forgeWorld(String(s)); }
      };

      // ---------- cloud save/load (inside IIFE) ----------
      let _cloudAutoSaveTimer = null;

      function _saveWorldToCloud() {
        if (typeof FB === 'undefined' || !FB.user || !W || !W.sceneReady) return;
        if (typeof showSyncStatus === 'function') showSyncStatus('☁️ Đang lưu...');
        try {
          const stateObj = {
            dayTicked: W.dayTicked, clockDay: W.clock.day, clockSpeed: W.clock.speed,
            rng: {
              gen: W.rng.gen.getState(), hist: W.rng.hist ? W.rng.hist.getState() : null,
              amb: W.rng.amb.getState(), det: W.rng.det.getState(),
              lang: W.rng.lang.getState(), whisper: W.rng.whisper ? W.rng.whisper.getState() : null
            },
            activeNamesM: W.activeNamesM, activeNamesF: W.activeNamesF,
            capitalRenamed: W.capitalRenamed, playerActions: W.playerActions || [],
            treasury: W.treasury, mana: W.mana, realmPop: W.realmPop, chroniclerId: W.chroniclerId,
            pol: W.pol, houses: W.houses,
            notables: (W.notables || []).map(n => {
              const c = {}; for (const k of Object.keys(n)) { if (k !== 'mesh' && k !== 'proxy') c[k] = n[k]; } return c;
            }),
            factions: W.factions, climate: W.climate, foreignPowers: W.foreignPowers,
            relics: W.relics, battlefields: W.battlefields, narrative: W.narrative || null,
            settlements: (W.settlements || []).map(s => ({
              id: s.id, pop: s.pop, unrest: s.unrest, owner: s.owner, fear: s.fear || 0,
              origName: s.origName, name: s.name, nameHistory: s.nameHistory || [],
              nameLockedUntil: s.nameLockedUntil || 0, mutations: s.mutations || 0,
              buildings: s.buildings || [], memory: s.memory || [], ruins: s.ruins || []
            }))
          };
          const chronEntries = (W.chron || []).slice(-500).map(e => ({ day: e.day, cls: e.cls, text: e.text }));
          
          let stateStr = JSON.stringify(stateObj);
          let chronStr = JSON.stringify(chronEntries);
          let isCompressed = false;
          
          if (typeof LZString !== 'undefined') {
             stateStr = LZString.compressToBase64(stateStr);
             chronStr = LZString.compressToBase64(chronStr);
             isCompressed = true;
          }

          FB.saveWorld(W.seed, {
            seed: W.seed, realmName: W.realmName || '', day: W.clock.day,
            population: W.realmPop || 0,
            lastPlayedAt: firebase.firestore.FieldValue.serverTimestamp(),
            stateJson: stateStr,
            chronicleJson: chronStr,
            isCompressed: isCompressed
          }).then(() => {
            if (typeof showSyncStatus === 'function') showSyncStatus('☁️ Đã lưu ✓');
          }).catch(e => {
            console.error('[FB] save:', e);
            if (typeof showSyncStatus === 'function') showSyncStatus('⚠️ Lưu thất bại');
          });
        } catch (e) {
          console.error('[FB] serialize:', e);
        }
      }
      // Expose for firebase-manager.js
      window.saveWorldToCloud = _saveWorldToCloud;

      function _startCloudAutoSave() {
        if (_cloudAutoSaveTimer) clearInterval(_cloudAutoSaveTimer);
        _cloudAutoSaveTimer = setInterval(() => {
          if (W && W.sceneReady && typeof FB !== 'undefined' && FB.user) _saveWorldToCloud();
        }, 60000);
      }

      // ---------- boot ----------
      initRenderer();
      initInput();
      initUI();
      (async function boot() {
        window.startSeed = function (seed) {
          if (seed === 'RANDOM') seed = String(Math.floor(Math.random() * 9000000) + 1000000);
          document.getElementById('splashScreen').style.display = 'none';
          const wm = document.getElementById('worldManager'); if (wm) wm.style.display = 'none';
          history.replaceState(null, '', '#s=' + encodeURIComponent(seed));
          document.getElementById('seedIn').value = seed;
          requestAnimationFrame(frame);
          forgeWorld(seed);
        };

        // Check Firebase auth
        if (typeof FB !== 'undefined' && !window._firebaseNotConfigured) {
          const user = await FB._authReady;
          if (user) {
            // Logged in — check for direct hash link
            const m = location.hash.match(/#s=(.+)/);
            if (m) {
              let seed = decodeURIComponent(m[1]);
              document.getElementById('loginScreen').style.display = 'none';
              document.getElementById('seedIn').value = seed;
              requestAnimationFrame(frame);
              forgeWorld(seed);
            }
            // Otherwise world manager is shown by firebase-manager.js
          }
          // If no user, login screen is shown by firebase-manager.js
        } else {
          // Firebase not available — original behavior
          const m = location.hash.match(/#s=(.+)/);
          if (m) {
            let seed = decodeURIComponent(m[1]);
            document.getElementById('seedIn').value = seed;
            requestAnimationFrame(frame);
            forgeWorld(seed);
          } else {
            document.getElementById('splashScreen').style.display = 'flex';
          }
        }
      })(); // close boot()

      function tickWitness(nowMs) {
        if (!W.witnessTarget || !W.witnessProxy) return;
        const p = W.witnessProxy;

        if (!p.isArmy) {
          if (nowMs > p.nextMove) {
            p.tx = p.s.x + rr(W.rng.gen, -20, 20);
            p.tz = p.s.z + rr(W.rng.gen, -20, 20);
            p.nextMove = nowMs + ri(W.rng.gen, 4000, 10000);
          }
          const dx = p.tx - p.position.x, dz = p.tz - p.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.5) {
            p.position.x += dx / dist * 0.04;
            p.position.z += dz / dist * 0.04;
            p.position.y = hAt(p.position.x, p.position.z) + 0.9;
            p.lookAt(p.position.x + dx, p.position.y, p.position.z + dz);
          }
        }

        if (nowMs > p.nextThought) {
          const bubble = document.getElementById('speechBubble');
          bubble.innerHTML = '<i>"' + generateWitnessThought(p.n) + '"</i>';
          p.nextThought = nowMs + ri(W.rng.gen, 6000, 12000);
        }

        _lv.copy(p.position).project(camera);
        const bubble = document.getElementById('speechBubble');
        if (_lv.z > 1 || _lv.z < -1) {
          bubble.style.display = 'none';
        } else {
          bubble.style.display = 'block';
          const px = (_lv.x + 1) / 2 * innerWidth, py = (1 - _lv.y) / 2 * innerHeight;
          bubble.style.left = px + 'px';
          bubble.style.top = (py - 60) + 'px';
        }
      }

      // --- Emergent Narrative Tests ---
      window.testNarrativeEngine = function () {
        console.log("Running NarrativeEngine Mock Tests...");
        // Save real state
        const realLog = W.eventLog;
        const realIdx = W.eventIdx;
        const realNar = W.narrative;
        const realNot = W.notables;

        // Setup mock
        W.eventLog = [];
        W.eventIdx = { byActor: new Map(), byHouse: new Map(), bySettlement: new Map(), byType: new Map() };
        W.narrative = { pendingArcs: [], completedArcs: [], abandonedArcs: [], activeOmens: [], lastScan: 0, lastNarrate: 0 };
        W.notables = [
          { id: 1, parent: null, alive: false }, // victim
          { id: 2, parent: null, alive: false }, // killer
          { id: 3, parent: 1, alive: true }      // victim's child (avenger)
        ];

        W.clock.day = 100; logEvent('kill', [2, 1], [], [], 'murder');
        W.clock.day = 1000; logEvent('kill', [3, 2], [], [], 'revenge');

        NarrativeEngine.checkVengeance();

        if (W.narrative.completedArcs.length === 1 && W.narrative.completedArcs[0].motif === 'vengeance') {
          console.log("✅ Vengeance arc matched successfully.");
        } else {
          console.error("❌ Vengeance arc failed to match.", W.narrative.completedArcs);
        }

        // Test false positive (wrong order)
        W.eventLog = [];
        W.eventIdx = { byActor: new Map(), byHouse: new Map(), bySettlement: new Map(), byType: new Map() };
        W.narrative.completedArcs = [];
        W.clock.day = 1000; logEvent('kill', [2, 1], [], [], 'murder'); // happened later
        W.clock.day = 100; logEvent('kill', [3, 2], [], [], 'revenge'); // happened before

        NarrativeEngine.checkVengeance();
        if (W.narrative.completedArcs.length === 0) {
          console.log("✅ Vengeance false positive avoided.");
        } else {
          console.error("❌ Vengeance false positive matched!", W.narrative.completedArcs);
        }

        // Restore real state
        W.eventLog = realLog;
        W.eventIdx = realIdx;
        W.narrative = realNar;
        W.notables = realNot;
        console.log("Tests completed.");
      };

    })();
  