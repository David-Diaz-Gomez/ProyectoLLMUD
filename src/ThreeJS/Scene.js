import * as THREE from "three";
import { loadModel } from "./LoadModel";
import { PlayIdel } from "./AnimController";

export let NombresAnimaciones = [];

// Encuadre de cámara: en vez de un solo set de valores fijos (que solo
// funcionaba bien a pantalla completa), se calibran 2 "anclas" a ojo —
// una para columnas angostas/altas (kiosko, grid de escritorio) y otra
// para tiras anchas/bajas (franja del avatar en móvil apilado) — y se
// interpola linealmente entre ambas según el aspect ratio REAL del
// contenedor en cada resize. Evita tener que hardcodear un valor por
// breakpoint y se adapta a cualquier tamaño de columna intermedio.
const FRAME_NARROW = { aspect: 0.3, zoom: 0.16, posX: -0.35, posY: 1.5, posZ: 3 };
const FRAME_WIDE = { aspect: 1.2, zoom: 0.34, posX: -0.6, posY: 1.45, posZ: 3 };

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

export function initScene(container) {
  // Creamos la escena
  const scene = new THREE.Scene();
  const color = new THREE.Color().setHex(0x0d0d16);
  scene.background = color;

  // Creamos la cámara (aspect placeholder; se corrige en el primer resize
  // real que reporte el ResizeObserver, antes de que se vea nada gracias
  // al #loaderStart que cubre la pantalla mientras carga el modelo).
  const camera = new THREE.PerspectiveCamera(75, 1, 0.01, 100);
  camera.fov = 19;

  function applyCameraFraming(aspect) {
    const t = clamp01(
      (aspect - FRAME_NARROW.aspect) / (FRAME_WIDE.aspect - FRAME_NARROW.aspect)
    );
    camera.zoom = lerp(FRAME_NARROW.zoom, FRAME_WIDE.zoom, t);
    camera.position.x = lerp(FRAME_NARROW.posX, FRAME_WIDE.posX, t);
    camera.position.y = lerp(FRAME_NARROW.posY, FRAME_WIDE.posY, t);
    camera.position.z = lerp(FRAME_NARROW.posZ, FRAME_WIDE.posZ, t);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  // Creamos el renderizador
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap; // Opcional: sombras suaves

  // Agregamos el canvas al DOM
  if (container) {
    container.appendChild(renderer.domElement);
  }

  // El tamaño del canvas se mide contra SU CONTENEDOR (la celda del
  // grid), no contra la ventana — así reacciona igual a un cambio de
  // breakpoint que a que el contenido de la columna izquierda cambie de
  // alto. El primer disparo del observer (siempre ocurre, async) sirve
  // como primer tamaño válido: no hace falta lógica aparte para "la
  // primera vez".
  if (container) {
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      const { width, height } = entry.contentRect;
      if (width <= 0 || height <= 0) return;
      renderer.setSize(width, height);
      applyCameraFraming(width / height);
    });
    resizeObserver.observe(container);
  }

  // Agregamos luces
  const ambientLight = new THREE.AmbientLight(0xffffff, 3);
  scene.add(ambientLight);

  const directionalLight = new THREE.DirectionalLight(0xffffff, 2);
  directionalLight.position.set(5, 10, 7.5);
  directionalLight.castShadow = false;

  const punto = new THREE.PointLight(0xffffff, 1, 100);
  punto.position.set(2, 2, 3);
  punto.intensity = 60;
  punto.decay = 2.5;
  punto.castShadow = true;
  punto.shadow.mapSize.width = 256 * 2;
  punto.shadow.mapSize.height = 256 * 2;
  punto.shadow.camera.near = 1;
  punto.shadow.camera.far = 500;
  punto.shadow.camera.left = -10;
  punto.shadow.camera.right = 10;
  punto.shadow.camera.top = 10;
  punto.shadow.camera.bottom = -10;
  punto.shadow.radius = 10;
  punto.shadow.blurSamples = 10;
  punto.shadow.bias = -0.001;
  punto.shadow.normalBias = 0.01;

  scene.add(punto);

  // Suelo y paredes (4 planos formando una caja)
  const floorGeometry = new THREE.PlaneGeometry(20, 20);
  const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x1b1b26 });

  // Piso
  const floor = new THREE.Mesh(floorGeometry, wallMaterial.clone());
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  scene.add(floor);

  // Pared trasera
  const wallBack = new THREE.Mesh(floorGeometry, wallMaterial.clone());
  wallBack.position.z = -1.5;
  wallBack.receiveShadow = true;
  wallBack.rotation.x = 0;
  scene.add(wallBack);

  // Cargar un modelo 3D
  let mixer = null;
  const clock = new THREE.Clock();

  loadModel("/models/robot.glb")
    .then(({ scene: model, animations }) => {
      scene.add(model);
      // TODO: estos valores estaban calibrados para el modelo Cyborg
      // original (proporciones distintas). Ajusta scale/position a ojo
      // viendo el resultado en el navegador con el nuevo robot.glb.
      model.scale.x = 1.5;
      model.scale.y = 1.5;
      model.scale.z = 1.5;
      model.position.z = -0.5;

      // Verificar si el modelo tiene animaciones
      if (animations && animations.length > 0) {
        mixer = new THREE.AnimationMixer(model);
        for (let i = 0; i < animations.length; i++) {
          const clip = animations[i];
          const action = mixer.clipAction(clip);
          NombresAnimaciones.push(action);
        }
      } else {
        console.log("El modelo no tiene animaciones.");
      }
      PlayIdel();
      document.getElementById("loaderStart").style.display = "none";
    })
    .catch((error) => {
      console.error("No se pudo cargar el modelo:", error);
    });

  // Animación
  function animate() {
    requestAnimationFrame(animate);
    const delta = clock.getDelta();
    if (mixer) mixer.update(delta);
    renderer.render(scene, camera);
  }
  animate();
}
