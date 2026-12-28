/**
 * WebGL2 Drone-Show Stippled Portrait Engine
 * Importance-samples ~15,000 luminous circular "drone" particles from profile_cutout.webp
 * (continuous sub-pixel stippling weighted by luminance + Sobel edges for crisp likeness),
 * launches them from a swirling 3D particle cloud, and settles into formation on pure black.
 */
(function initDronePortrait() {
    const wrap = document.getElementById('hero-portrait-wrap');
    const img = document.getElementById('hero-portrait-img');
    if (!wrap || !img) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function compileShader(gl, type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
            const err = gl.getShaderInfoLog(s);
            gl.deleteShader(s);
            throw new Error(err || 'Shader compile error');
        }
        return s;
    }

    function createProgram(gl, vsSrc, fsSrc) {
        const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
        const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            throw new Error(gl.getProgramInfoLog(prog) || 'Program link error');
        }
        return prog;
    }

    function sampleDronePoints(image) {
        const S = 512; // High-res sampling for razor-sharp eye/facial detail
        const off = document.createElement('canvas');
        off.width = S;
        off.height = S;
        const ctx = off.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, S, S);
        const data = ctx.getImageData(0, 0, S, S).data;

        const lum = new Float32Array(S * S);
        const alpha = new Float32Array(S * S);
        for (let i = 0; i < S * S; i++) {
            const o = i * 4;
            alpha[i] = data[o + 3] / 255;
            lum[i] = (0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]) / 255;
        }

        // Compute Sobel edge map
        const edgeMap = new Float32Array(S * S);
        for (let y = 1; y < S - 1; y++) {
            for (let x = 1; x < S - 1; x++) {
                const i = y * S + x;
                if (alpha[i] < 0.15) continue;
                const gx =
                    -lum[(y - 1) * S + (x - 1)] + lum[(y - 1) * S + (x + 1)]
                    - 2 * lum[i - 1] + 2 * lum[i + 1]
                    - lum[(y + 1) * S + (x - 1)] + lum[(y + 1) * S + (x + 1)];
                const gy =
                    -lum[(y - 1) * S + (x - 1)] - 2 * lum[(y - 1) * S + x] - lum[(y - 1) * S + (x + 1)]
                    + lum[(y + 1) * S + (x - 1)] + 2 * lum[(y + 1) * S + x] + lum[(y + 1) * S + (x + 1)];
                const aEdge =
                    Math.abs(alpha[i - 1] - alpha[i + 1]) +
                    Math.abs(alpha[i - S] - alpha[i + S]);
                edgeMap[i] = Math.min(1.0, Math.hypot(gx, gy) * 1.1 + aEdge * 0.55);
            }
        }

        // Build cumulative importance weights (stipple density proportional to brightness + contours)
        const weights = new Float32Array(S * S);
        let totalWeight = 0;
        for (let y = 1; y < S - 1; y++) {
            for (let x = 1; x < S - 1; x++) {
                const i = y * S + x;
                const a = alpha[i];
                if (a < 0.15) continue;

                const l = lum[i];
                const e = edgeMap[i];
                // Stipple density: bright skin & shirt packed densely, dark eyes/brows/beard stay crisp negative space
                let w = Math.pow(l, 1.55) * 1.15 + Math.pow(e, 1.2) * 0.26;
                // Keep dark jacket interior dark (like the reel) with subtle navy contour stipples
                if (l < 0.25) {
                    w = 0.025 + Math.pow(e, 1.1) * 0.24;
                }
                w *= a;
                weights[i] = w;
                totalWeight += w;
            }
        }

        // Stratified + importance sampling for ~24,000 crisp luminous drones
        const TARGET = 24000;
        const targets = [];
        const starts = [];
        const colors = [];
        const meta = []; // [size, delay, phase, twinkle]

        // Deterministic PRNG for clean repeatable portrait distribution
        let seed = 1337;
        function rand() {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        }

        let acc = 0;
        const step = totalWeight / TARGET;
        let nextSample = rand() * step;

        for (let y = 1; y < S - 1; y++) {
            for (let x = 1; x < S - 1; x++) {
                const i = y * S + x;
                const w = weights[i];
                if (w <= 0) continue;
                acc += w;
                while (acc >= nextSample && targets.length / 3 < TARGET) {
                    nextSample += step;

                    // Sub-pixel jitter removes grid artifacts completely
                    const px = x + (rand() - 0.5);
                    const py = y + (rand() - 0.5);
                    const nx = (px / S) * 2 - 1;
                    const ny = 1 - (py / S) * 2;

                    const l = lum[i];
                    const e = edgeMap[i];
                    const radial = Math.hypot(nx * 1.1, (ny - 0.18) * 1.15);
                    const nz = Math.max(-0.15, 0.22 * (1 - Math.min(1, radial)) + 0.10 * l);

                    // Swirling 3D drone cloud start position
                    const angle = rand() * Math.PI * 2;
                    const dist = 0.35 + rand() * 1.25;
                    const sx = Math.cos(angle) * dist * 1.1;
                    const sy = Math.sin(angle) * dist * 0.9 - 0.15;
                    const sz = (rand() - 0.5) * 1.4;

                    // Full natural portrait colors with subtle vibrancy + shadow lift for navy blazer & hair
                    let r0 = data[i * 4] / 255;
                    let g0 = data[i * 4 + 1] / 255;
                    let b0 = data[i * 4 + 2] / 255;
                    const avg = (r0 + g0 + b0) / 3;
                    const sat = 1.22;
                    r0 = Math.max(0, Math.min(1, avg + (r0 - avg) * sat));
                    g0 = Math.max(0, Math.min(1, avg + (g0 - avg) * sat));
                    b0 = Math.max(0, Math.min(1, avg + (b0 - avg) * sat));

                    // Lift dark shadows slightly so navy suit & hair keep color
                    const shadowLift = Math.pow(Math.max(0, 0.45 - l) / 0.45, 1.4) * 0.14;
                    const cr = Math.min(1.0, Math.pow(r0, 0.86) * 1.08 + shadowLift * 0.75);
                    const cg = Math.min(1.0, Math.pow(g0, 0.86) * 1.06 + shadowLift * 0.85);
                    const cb = Math.min(1.0, Math.pow(b0, 0.86) * 1.06 + shadowLift * 1.10);
                    const ca = Math.min(1.0, 0.85 + 0.15 * Math.max(l, e));

                    // Crisp glowing circular dots that hold tonal density cleanly
                    const dotSize = 0.82 + 0.44 * l + 0.18 * e;
                    const delay = rand() * 0.38 + Math.max(0, (1.0 - ny) * 0.14);
                    const phase = rand() * Math.PI * 2;

                    targets.push(nx, ny, nz);
                    starts.push(sx, sy, sz);
                    colors.push(cr, cg, cb, ca);
                    meta.push(dotSize, delay, phase, rand());
                }
            }
        }

        return {
            count: targets.length / 3,
            targets: new Float32Array(targets),
            starts: new Float32Array(starts),
            colors: new Float32Array(colors),
            meta: new Float32Array(meta),
        };
    }

    const VS = `#version 300 es
    precision highp float;

    layout(location = 0) in vec2 aQuad;
    layout(location = 1) in vec3 aTarget;
    layout(location = 2) in vec3 aStart;
    layout(location = 3) in vec4 aColor;
    layout(location = 4) in vec4 aMeta; // size, delay, phase, randSeed

    uniform float uTime;
    uniform float uBuild;
    uniform vec2 uMouse;
    uniform float uMouseActive;
    uniform float uDotBase;
    uniform vec2 uResolution;

    out vec2 vUv;
    out vec4 vColor;
    out float vAlpha;

    void main() {
        float t = clamp((uBuild * 1.45 - aMeta.y) / 0.85, 0.0, 1.0);
        // Smooth ease-out quintic flight
        float ease = 1.0 - pow(1.0 - t, 4.0);

        // Swirling drone flight path before locking into portrait
        float swirlAngle = (1.0 - ease) * (2.4 + aMeta.w * 2.2);
        float cs = cos(swirlAngle), sn = sin(swirlAngle);
        vec3 sRot = vec3(
            aStart.x * cs - aStart.z * sn,
            aStart.y + sin(uTime * 1.4 + aMeta.z) * 0.08 * (1.0 - ease),
            aStart.x * sn + aStart.z * cs
        );

        vec3 pos = mix(sRot, aTarget, ease);

        // Subtle live drone hover once in formation
        float hoverAmp = 0.0022 * ease;
        pos.x += sin(uTime * 1.8 + aMeta.z) * hoverAmp;
        pos.y += cos(uTime * 1.5 + aMeta.z * 1.3) * hoverAmp;

        // Gentle 3D cursor parallax
        float yaw = uMouse.x * 0.09;
        float pitch = -uMouse.y * 0.06;
        float cy = cos(yaw), sy = sin(yaw);
        float cp = cos(pitch), sp = sin(pitch);
        vec3 rPos = vec3(pos.x * cy + pos.z * sy, pos.y, -pos.x * sy + pos.z * cy);
        rPos = vec3(rPos.x, rPos.y * cp - rPos.z * sp, rPos.y * sp + rPos.z * cp);

        // Soft hover glow & micro-scatter without opening holes
        vec2 toMouse = rPos.xy - uMouse;
        float dist = length(toMouse);
        float ripple = exp(-dist * dist * 16.0) * uMouseActive * ease;
        rPos.xy += normalize(toMouse + vec2(0.0001)) * ripple * 0.006;
        rPos.z += ripple * 0.05;

        float camDist = 2.45;
        float persp = camDist / (camDist - rPos.z);
        vec2 ndc = rPos.xy * persp * 0.96;

        // Drone twinkle
        float twinkle = 0.84 + 0.16 * sin(uTime * 3.2 + aMeta.z * 5.0);
        float pxSize = uDotBase * aMeta.x * persp * (1.0 + ripple * 0.35);
        vec2 quadOffset = aQuad * (pxSize / uResolution) * 2.0;

        gl_Position = vec4(ndc + quadOffset, 0.0, 1.0);
        vUv = aQuad * 2.0; // [-1, 1]
        vColor = aColor;
        vColor.rgb = mix(vColor.rgb, vec3(0.85, 0.90, 1.0), ripple * 0.5);
        vAlpha = aColor.a * smoothstep(0.0, 0.18, t) * twinkle;
    }`;

    const FS = `#version 300 es
    precision highp float;

    in vec2 vUv;
    in vec4 vColor;
    in float vAlpha;

    out vec4 fragColor;

    void main() {
        float d = length(vUv);
        if (d > 1.0) discard;

        // Crisp luminous drone core + soft radial bloom halo
        float core = smoothstep(0.84, 0.28, d);
        float halo = exp(-d * d * 2.8) * 0.48;
        float intensity = clamp(core + halo, 0.0, 1.0);

        float a = intensity * vAlpha;
        if (a < 0.02) discard;

        vec3 col = clamp(vColor.rgb * (1.05 + 0.28 * core), 0.0, 1.0);
        fragColor = vec4(col, a);
    }`;

    function boot(image) {
        const canvas = document.createElement('canvas');
        canvas.className = 'w-full h-full block select-none cursor-pointer';
        canvas.title = 'Click to replay drone assembly';
        canvas.style.maskImage = 'linear-gradient(to bottom, black 56%, transparent 97%)';
        canvas.style.webkitMaskImage = 'linear-gradient(to bottom, black 56%, transparent 97%)';

        const gl = canvas.getContext('webgl2', {
            alpha: true,
            antialias: true,
            premultipliedAlpha: false,
            powerPreference: 'high-performance',
        });
        if (!gl) return;

        let prog, sample;
        try {
            prog = createProgram(gl, VS, FS);
            sample = sampleDronePoints(image);
        } catch (err) {
            console.warn('Drone portrait fallback:', err);
            return;
        }

        // Hide static <img> cleanly (pure drone-dot portrait like the reference)
        img.style.opacity = '0';
        img.style.position = 'absolute';
        img.style.inset = '0';
        wrap.appendChild(canvas);

        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);

        const quadVerts = new Float32Array([
            -0.5, -0.5,
             0.5, -0.5,
            -0.5,  0.5,
             0.5,  0.5,
        ]);
        const quadBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        function bindInstanced(loc, arr, size) {
            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
            gl.vertexAttribDivisor(loc, 1);
        }
        bindInstanced(1, sample.targets, 3);
        bindInstanced(2, sample.starts, 3);
        bindInstanced(3, sample.colors, 4);
        bindInstanced(4, sample.meta, 4);

        const uTimeLoc = gl.getUniformLocation(prog, 'uTime');
        const uBuildLoc = gl.getUniformLocation(prog, 'uBuild');
        const uMouseLoc = gl.getUniformLocation(prog, 'uMouse');
        const uMouseActiveLoc = gl.getUniformLocation(prog, 'uMouseActive');
        const uDotBaseLoc = gl.getUniformLocation(prog, 'uDotBase');
        const uResLoc = gl.getUniformLocation(prog, 'uResolution');

        let width = 0, height = 0, dpr = 1;
        function resize() {
            dpr = Math.min(window.devicePixelRatio || 1, 2);
            const rect = wrap.getBoundingClientRect();
            width = Math.max(1, Math.round(rect.width * dpr));
            height = Math.max(1, Math.round(rect.height * dpr));
            if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width;
                canvas.height = height;
            }
            gl.viewport(0, 0, width, height);
        }
        resize();
        window.addEventListener('resize', resize, { passive: true });

        let targetX = 0, targetY = 0, curX = 0, curY = 0;
        let targetActive = 0, curActive = 0;

        window.addEventListener('pointermove', (e) => {
            const rect = wrap.getBoundingClientRect();
            const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
            const ny = 1 - ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2;
            targetX = Math.max(-1.2, Math.min(1.2, nx));
            targetY = Math.max(-1.2, Math.min(1.2, ny));
            const inside = e.clientX >= rect.left && e.clientX <= rect.right &&
                           e.clientY >= rect.top && e.clientY <= rect.bottom;
            targetActive = inside ? 1 : 0;
        }, { passive: true });

        let assemblyStart = null;
        window.addEventListener('intro:dismissed', () => {
            if (assemblyStart === null) assemblyStart = performance.now();
        });
        setTimeout(() => {
            if (assemblyStart === null) assemblyStart = performance.now();
        }, 1600);

        // Allow clicking the portrait to replay the drone-show assembly
        canvas.addEventListener('click', () => {
            assemblyStart = performance.now();
        });

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

        function render(now) {
            if (prefersReduced) {
                assemblyStart = 0;
            }
            const t = now * 0.001;
            const build = assemblyStart === null
                ? 0.0
                : Math.min(1.0, (now - assemblyStart) / 2600);

            curX += (targetX - curX) * 0.08;
            curY += (targetY - curY) * 0.08;
            curActive += (targetActive - curActive) * 0.08;

            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);

            gl.useProgram(prog);
            gl.bindVertexArray(vao);

            gl.uniform1f(uTimeLoc, t);
            gl.uniform1f(uBuildLoc, prefersReduced ? 1.0 : build);
            gl.uniform2f(uMouseLoc, curX, curY);
            gl.uniform1f(uMouseActiveLoc, curActive);
            gl.uniform1f(uDotBaseLoc, Math.max(3.6, width * 0.0062));
            gl.uniform2f(uResLoc, width, height);

            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sample.count);

            if (!prefersReduced) {
                requestAnimationFrame(render);
            }
        }
        requestAnimationFrame(render);
    }

    if (img.complete && img.naturalWidth > 0) {
        boot(img);
    } else {
        img.addEventListener('load', () => boot(img), { once: true });
    }
})();
