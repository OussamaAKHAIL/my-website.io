/*
  Floating 3D Arrow antenna (145/437 MHz).
  It drifts like the other floating objects, but the cursor can push it:
  hitting a rod near its tip makes it spin, hitting the middle moves it away.
  Pushed out of the window, it comes back from the other side after a while.
*/
(function () {
    // ---- Easy settings ----
    const SIZE = 380;          // size on screen, in pixels
    const DRIFT_SPEED = 14;    // speed when nobody touches it, in pixels per second
    const SPIN_SPEED = 0.25;   // spin when nobody touches it, in radians per second
    const PUSH = 0.8;          // strength of the cursor's push
    const CALM_DOWN = 1.3;     // seconds it takes to slow down after a push
    const RETURN_AFTER = 8;    // seconds it stays away once it has left the screen
    const TOUCH_DISTANCE = 12; // how close the cursor must be to a rod, in pixels

    // The page hides large floating objects on small screens, so skip the download there too
    if (!window.matchMedia('(min-width: 769px)').matches) return;

    // ---- Shape, measured on the CAD picture. Position along the boom, then length ----
    const VHF_RODS = [[0, 608], [207, 577], [444, 514]];
    const UHF_RODS = [[-8, 190], [100, 175], [196, 161], [279, 165], [347, 162], [376, 162], [453, 151]];
    const BOOM = [-50, 462];
    const HANDLE = [-139, -45];
    const CENTER = 190;        // point of the boom the antenna turns around
    const RADIUS = 385;        // sphere that contains the whole antenna
    const GYRATION = 0.3;      // how hard it is to spin, as a part of RADIUS

    function buildAntenna(THREE) {
        const antenna = new THREE.Group();
        const black = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.5, metalness: 0.25 });
        const metal = new THREE.MeshStandardMaterial({ color: 0xc3c8cf, roughness: 0.35, metalness: 0.4 });
        const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
        // Soft glow: two wider see-through layers behind each part (BackSide keeps them
        // from covering it). Much lighter than a CSS filter.
        const glow = [[4, 0.1], [9, 0.05]].map(([size, opacity]) => ({
            size, material: new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, side: THREE.BackSide })
        }));
        const segments = []; // straight parts the cursor can touch

        function cylinder(material, axis, from, to, r1, r2) {
            const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, from.distanceTo(to), 20), material);
            mesh.quaternion.setFromUnitVectors(Y, axis);
            mesh.position.copy(from).add(to).multiplyScalar(0.5);
            antenna.add(mesh);
        }
        const at = (x, axis, d) => new THREE.Vector3(x - CENTER, 0, 0).addScaledVector(axis, d);

        function rod(x, axis, length) {
            const h = length / 2;
            cylinder(metal, axis, at(x, axis, -h), at(x, axis, h), 2.6, 2.6);
            for (const { size, material } of glow) {
                cylinder(material, axis, at(x, axis, -h - 5), at(x, axis, h + 5), 2.6 + size, 2.6 + size);
            }
            for (const side of [-1, 1]) {
                cylinder(black, axis, at(x, axis, side * h - 5), at(x, axis, side * h + 5), 4.6, 4.6);
            }
            segments.push([at(x, axis, -h), at(x, axis, h)]);
        }
        VHF_RODS.forEach(([x, length]) => rod(x, Y, length));
        UHF_RODS.forEach(([x, length]) => rod(x, Z, length));

        const boom = new THREE.Mesh(new THREE.BoxGeometry(BOOM[1] - BOOM[0], 15, 15), black);
        boom.position.x = (BOOM[0] + BOOM[1]) / 2 - CENTER;
        antenna.add(boom);

        const [back, front] = HANDLE;
        cylinder(black, X, at(back, X, 0), at(front, X, 0), 15, 15);           // grip
        cylinder(black, X, at(front - 6, X, 0), at(front + 2, X, 0), 23, 23);  // front guard
        cylinder(black, X, at(back - 8, X, 0), at(back + 10, X, 0), 22, 15);   // flared end
        for (const { size, material } of glow) {
            cylinder(material, X, at(front, X, 0), at(BOOM[1] + size, X, 0), 8 + size, 8 + size);
            cylinder(material, X, at(back - 8 - size, X, 0), at(front + 2 + size, X, 0), 18 + size, 18 + size);
        }
        segments.push([at(back, X, 0), at(BOOM[1], X, 0)]);

        const setGlow = color => glow.forEach(({ material }) => material.color.set(color));
        return { antenna, segments, setGlow };
    }

    function start() {
        const THREE = window.THREE;
        const container = document.getElementById('floatingComponents');
        if (!THREE || !container) return;

        let renderer;
        try {
            renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        } catch (e) {
            return; // no WebGL: the page simply has no antenna
        }
        const canvas = renderer.domElement;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.setSize(SIZE, SIZE);
        canvas.className = 'floating-antenna';
        canvas.setAttribute('aria-hidden', 'true');
        container.appendChild(canvas);

        const FOV = 28;
        const distance = RADIUS / Math.sin(THREE.MathUtils.degToRad(FOV / 2));
        const pixelsPerUnit = SIZE / (2 * distance * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
        const camera = new THREE.PerspectiveCamera(FOV, 1, distance - RADIUS, distance + RADIUS);
        camera.position.z = distance;
        camera.updateMatrixWorld();

        const scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xffffff, 0x556070, 0.9));
        const sun = new THREE.DirectionalLight(0xffffff, 1.1);
        sun.position.set(-0.5, 1, 1);
        const rim = new THREE.DirectionalLight(0x66ddff, 0.7);
        rim.position.set(1, -0.4, -0.6);
        const { antenna, segments, setGlow } = buildAntenna(THREE);
        scene.add(sun, rim, antenna);

        // ---- Movement. Screen pixels with y pointing up, so it matches the 3D world ----
        const center = new THREE.Vector2(window.innerWidth * 0.86, -window.innerHeight * 0.42);
        const angle = Math.random() * Math.PI * 2;
        const drift = new THREE.Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(DRIFT_SPEED);
        const velocity = drift.clone();
        const calmSpin = new THREE.Vector3(0.35, 1, 0.2).normalize().multiplyScalar(SPIN_SPEED);
        const spin = calmSpin.clone();
        // Start at the angle of the CAD picture: where the boom, VHF and UHF directions point
        antenna.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
            new THREE.Vector3(0.865, -0.254, 0.432),
            new THREE.Vector3(0, 0.862, 0.506),
            new THREE.Vector3(-0.501, -0.438, 0.746)
        ));
        const gyration = GYRATION * RADIUS * pixelsPerUnit;

        // Rod nearest to a point of the screen, with the 3D arm from the center to that spot
        const a = new THREE.Vector3(), b = new THREE.Vector3();
        function touchedArm(x, y) {
            let best = TOUCH_DISTANCE, arm = null;
            for (const [from, to] of segments) {
                a.copy(from).applyQuaternion(antenna.quaternion);
                b.copy(to).applyQuaternion(antenna.quaternion);
                const ka = pixelsPerUnit * distance / (distance - a.z);
                const kb = pixelsPerUnit * distance / (distance - b.z);
                const ax = center.x + a.x * ka, ay = center.y + a.y * ka;
                const dx = center.x + b.x * kb - ax, dy = center.y + b.y * kb - ay;
                const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
                const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
                if (d < best) {
                    best = d;
                    arm = a.clone().lerp(b, t).multiplyScalar(pixelsPerUnit);
                }
            }
            return arm;
        }

        // Make the touched spot move along with the cursor
        const cursorSpeed = new THREE.Vector3(), change = new THREE.Vector3();
        function push(arm) {
            const spotSpeed = new THREE.Vector3().crossVectors(spin, arm);
            spotSpeed.x += velocity.x;
            spotSpeed.y += velocity.y;
            change.copy(cursorSpeed).sub(spotSpeed).setZ(0);
            if (change.dot(cursorSpeed) <= 0) return; // it already moves away faster than the cursor
            const leverage = arm.lengthSq() - Math.pow(arm.dot(change) / change.length(), 2);
            change.multiplyScalar(PUSH / (1 + leverage / (gyration * gyration)));
            velocity.x += change.x;
            velocity.y += change.y;
            spin.add(new THREE.Vector3().crossVectors(arm, change).divideScalar(gyration * gyration));
            velocity.clampLength(0, 900);
            spin.clampLength(0, 9);
        }

        let last = null;
        let returnAt = 0; // when it comes back, or 0 while it is on screen
        window.addEventListener('pointermove', e => {
            const now = { x: e.clientX, y: -e.clientY, time: e.timeStamp };
            if (!returnAt && last && now.time - last.time < 500) { // a longer pause means a new movement
                const dt = Math.max(now.time - last.time, 4) / 1000;
                const dx = now.x - last.x, dy = now.y - last.y, length = Math.hypot(dx, dy);
                cursorSpeed.set(dx / dt, dy / dt, 0).clampLength(0, 1500);
                // Check the whole path of the cursor, so a fast move can't jump over a rod
                const steps = Math.min(40, Math.ceil(length / 8));
                for (let i = 1; i <= steps; i++) {
                    const x = last.x + dx * i / steps, y = last.y + dy * i / steps;
                    if (Math.hypot(x - center.x, y - center.y) > SIZE / 2 + TOUCH_DISTANCE) continue;
                    const arm = touchedArm(x, y);
                    if (arm) { push(arm); break; }
                }
            }
            last = now;
        }, { passive: true });

        // Coming back into the window somewhere else is not a stroke
        document.documentElement.addEventListener('pointerleave', () => { last = null; });

        // Once fully out of the window, wait, then glide in from the opposite side.
        // Returns true while the antenna is away.
        const exit = new THREE.Vector2();
        function isAway(time) {
            const w = window.innerWidth, h = window.innerHeight, half = SIZE / 2;
            if (!returnAt) {
                exit.set(
                    center.x > w + half ? 1 : center.x < -half ? -1 : 0,
                    center.y > half ? 1 : center.y < -h - half ? -1 : 0
                );
                if (!exit.x && !exit.y) return false;
                if (exit.x) exit.y = 0;
                returnAt = time + RETURN_AFTER * 1000;
                canvas.style.visibility = 'hidden';
            }
            if (time < returnAt) return true;

            const along = 0.25 + Math.random() * 0.5;
            if (exit.x) center.set(exit.x > 0 ? -half : w + half, -h * along);
            else center.set(w * along, exit.y > 0 ? -h - half : half);
            drift.copy(exit).rotateAround(new THREE.Vector2(), (Math.random() - 0.5) * 1.5).multiplyScalar(DRIFT_SPEED);
            velocity.copy(exit).multiplyScalar(SIZE * 0.75 / CALM_DOWN);
            spin.copy(calmSpin);
            returnAt = 0;
            canvas.style.visibility = '';
            return false;
        }

        const turn = new THREE.Quaternion(), axis = new THREE.Vector3();
        let previous = performance.now();
        function animate(time) {
            const dt = Math.min(Math.max(time - previous, 0) / 1000, 0.1);
            previous = time;

            // Slow down gently to the normal drift and spin
            const calm = 1 - Math.exp(-dt / CALM_DOWN);
            velocity.lerp(drift, calm);
            spin.lerp(calmSpin, calm);

            center.addScaledVector(velocity, dt);
            if (isAway(time)) return requestAnimationFrame(animate);

            const speed = spin.length();
            if (speed > 0) antenna.quaternion.premultiply(turn.setFromAxisAngle(axis.copy(spin).divideScalar(speed), speed * dt));

            canvas.style.transform = `translate(${center.x - SIZE / 2}px, ${-center.y - SIZE / 2}px)`;
            setGlow(document.documentElement.classList.contains('dark') ? 0x00ffff : 0xffa200);
            renderer.render(scene, camera);
            requestAnimationFrame(animate);
        }
        requestAnimationFrame(animate);
    }

    // Load the 3D library after the page, so it never slows down the first display
    window.addEventListener('load', () => {
        const script = document.createElement('script');
        script.src = 'vendor/three.min.js';
        script.onload = start;
        document.head.appendChild(script);
    });
})();
