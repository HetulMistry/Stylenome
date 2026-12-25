import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const build = dirname(createRequire(import.meta.url).resolve("three"));

/**
 * A three.js scene that is loaded after the page has rendered. It turns back and
 * forth by itself and follows scrolling, the pointer and dragging. With `blocked`,
 * its canvas can never open WebGL.
 */
export const threePage = (blocked = false) => `<!doctype html>
<html lang="en"><head><title>Three.js fixture</title><style>
body { margin: 0; background: #101820; color: #fff; font: 16px Arial, sans-serif; }
canvas { position: fixed; inset: 0; width: 100vw; height: 100vh; }
main { position: relative; pointer-events: none; height: 2600px; }
h1 { margin: 0; padding: 40px; font-size: 48px; color: #ffcc66; }
</style></head><body><main><h1 id="title">Around the scene</h1></main><script>
setTimeout(async () => {
  const THREE = await import("/three.module.js");
  const canvas = document.body.appendChild(document.createElement("canvas"));
  canvas.id = "late";
  document.body.prepend(canvas);
  ${blocked ? 'canvas.getContext("2d");' : ""}
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#203040");
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 50);
  scene.add(new THREE.AmbientLight("#ffffff", 1));
  const sun = new THREE.DirectionalLight("#ffffff", 2);
  sun.position.set(2, 3, 4);
  scene.add(sun);
  const add = (name, color, x) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color }));
    mesh.name = name;
    mesh.position.x = x;
    scene.add(mesh);
    return mesh;
  };
  const idle = add("idle", "#ff5a28", -2);
  const scrolled = add("scrolled", "#2878ff", 0);
  const dragged = add("dragged", "#28dc78", 2);
  let turn = 0, from = null;
  const pointer = [0, 0];
  addEventListener("pointermove", (event) => {
    pointer[0] = (event.clientX / innerWidth) * 2 - 1;
    pointer[1] = (event.clientY / innerHeight) * 2 - 1;
    if (from !== null) turn = (event.clientX - from) / 100;
  });
  addEventListener("pointerdown", (event) => { from = event.clientX; });
  addEventListener("pointerup", () => { from = null; turn = 0; });
  renderer.setAnimationLoop((time) => {
    if (renderer.domElement.width !== innerWidth || renderer.domElement.height !== innerHeight) {
      renderer.setSize(innerWidth, innerHeight, false);
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
    }
    idle.rotation.z = Math.sin(time / 250) * 0.6;
    scrolled.position.y = (scrollY / (document.documentElement.scrollHeight - innerHeight)) * 2;
    scrolled.rotation.y = 0.5;
    dragged.rotation.y = turn;
    camera.position.set(pointer[0], -pointer[1], 6);
    renderer.render(scene, camera);
  });
}, 1500);
</script></body></html>`;

/** The library from node_modules, so that the test needs no network. */
export const threeFiles: Record<string, string> = Object.fromEntries(
  ["three.module.js", "three.core.js"].map((name) => [
    `/${name}`,
    readFileSync(join(build, name), "utf8"),
  ]),
);
