// Le design avec Blender — livre 3D dont le visiteur tourne les pages.
// Repères repris de livre.py (unités Blender = mètres). Blender est en z-haut, Three.js en y-haut :
// (x, y, z) Blender -> (x, z, -y) Three.js. Reliure sur l'axe z à x = 0, page droite de x = 0 à W.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Nombre de doubles pages proposées (Infinity = tout le livre).
const NB_DOUBLES_MAX = Infinity;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
// Couverture fine (livre broché) ; blocs de pages : TL à gauche, TR à droite.
const W = 1.4, H = 2.0, TL = 0.04, TR = 0.07, CB = 0.008, OV = 0.022;
const HG = (TL + TR) / 2 + 0.004, EPS = 0.0012;
const NS = 48, LAG = 0.85;

// Pages courbées comme un vrai livre ouvert : chaque page part du fond de la reliure, monte vite, puis redescend
// doucement jusqu'à l'épaisseur de son bloc sur la tranche. Le profil est donné par la pente ψ(s) le long de la page
// (s = abscisse curviligne de 0 à 1) : la page garde sa longueur W, le texte n'est pas étiré.
// k = ouverture (0 : livre fermé, pages à plat ; 1 : livre ouvert).
const Y_RELIURE = 0.006, X_RELIURE = 0.004, PSI_A = 1.15, PSI_S = 0.1;
const psi = (s, b) => PSI_A * Math.exp(-s / PSI_S) - b * s;
function profil(T, b, k, out = { x: new Float32Array(NS + 1), y: new Float32Array(NS + 1) }) {
  let x = X_RELIURE, y = lerp(T, Y_RELIURE, k); const ds = W / NS;
  out.x[0] = x; out.y[0] = y;
  for (let i = 0; i < NS; i++) {
    const phi = k * psi((i + 0.5) / NS, b);
    x += ds * Math.cos(phi); y += ds * Math.sin(phi); out.x[i + 1] = x; out.y[i + 1] = y;
  }
  return out;
}
function penteFin(T) {   // b tel que la page ouverte retombe à la hauteur T sur la tranche
  let a = -1, b = 1;
  for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (profil(T, m, 1).y[NS] > T) a = m; else b = m; }
  return (a + b) / 2;
}
const B_D = penteFin(TR), B_G = penteFin(TL);
const PSI_D = Float32Array.from({ length: NS }, (_, i) => psi((i + 0.5) / NS, B_D));
const PSI_G = Float32Array.from({ length: NS }, (_, i) => psi((i + 0.5) / NS, B_G));
const PROFIL_D = profil(TR, B_D, 1), PROFIL_G = profil(TL, B_G, 1);
const hauteurA = (P, x) => { let i = 0; while (i < NS && P.x[i + 1] < x) i++; const t = clamp((x - P.x[i]) / (P.x[i + 1] - P.x[i]), 0, 1); return lerp(P.y[i], P.y[i + 1], t); };
const Y_D = hauteurA(PROFIL_D, W / 2), Y_G = hauteurA(PROFIL_G, W / 2);   // hauteur moyenne des pages droite et gauche
const Y_CRETE = Math.max(...PROFIL_D.y);
const OBJ_X = 0.70, OBJ_Z = -0.12;                    // centre de la page droite, un peu vers le haut
const PETIT_ECRAN = Math.min(screen.width, screen.height) < 700;
const MOINS_DE_MOUVEMENT = matchMedia('(prefers-reduced-motion: reduce)').matches;
const VITESSE = MOINS_DE_MOUVEMENT ? 0.6 : 1;

const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
// DA : papier gris clair, toile noire pour le livre principal (gris clair pour les entretiens), typo Redaction
const PAPIER = srgb(0.78, 0.78, 0.77), TOILE = srgb(0.11, 0.105, 0.10);
const PAPIER_CSS = 'rgb(199,199,196)', TOILE_CSS = 'rgb(28,27,26)';
const POLICE = 'Redaction, Georgia, "Times New Roman", serif';
const TITRE_LIVRE = 'Le design avec blender';   // graphie de la maquette

const doux = t => 0.5 - 0.5 * Math.cos(Math.PI * t);
const sortie = t => 1 - Math.pow(1 - t, 3);
const rebondSortie = (t, s = 1.6) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
const rebondEntree = (t, s = 1.2) => (s + 1) * t * t * t - s * t * t;
const VERSION = new URL(import.meta.url).search;   // « ?v=… » de index.html, repris sur tous les fichiers : le changer vide le cache des visiteurs
const $ = id => document.getElementById(id);

// ---------------------------------------------------------------- rendu
const canvas = $('scene');
// tampon de profondeur logarithmique : les pièces très proches des objets 3D ne scintillent plus vues de loin
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, PETIT_ECRAN ? 1.75 : 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.85;
scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3a3a, 0.06));
// La lumière vient du haut : un projecteur au-dessus du livre, dont la tache blanche sur le sol fait le halo de la DA.
const LUMIERE = { intensite: 1.3, angle: 0.36, penombre: 0.7, hauteur: 7.5, cibleZ: -0.8 };
const soleil = new THREE.SpotLight(0xffffff, LUMIERE.intensite, 0, LUMIERE.angle, LUMIERE.penombre, 0);
soleil.position.set(0.35, LUMIERE.hauteur, LUMIERE.cibleZ + 1.3);
soleil.target.position.set(0, 0, LUMIERE.cibleZ);
soleil.castShadow = true;
soleil.shadow.mapSize.set(PETIT_ECRAN ? 1024 : 2048, PETIT_ECRAN ? 1024 : 2048);
soleil.shadow.camera.near = 4; soleil.shadow.camera.far = 10;
soleil.shadow.bias = -0.0003;
soleil.shadow.normalBias = 0.004;
soleil.shadow.radius = 5;
scene.add(soleil, soleil.target);

const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 30);

// ---------------------------------------------------------------- matières
function texTranche() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(212,212,210)'; g.fillRect(0, 0, 4, 256);
  for (let y = 0; y < 256; y += 3) { g.fillStyle = `rgba(60,60,60,${0.06 + Math.random() * 0.1})`; g.fillRect(0, y, 4, 1); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
const mToile = new THREE.MeshStandardMaterial({ color: TOILE, roughness: 0.75 });
const mTranche = new THREE.MeshStandardMaterial({ map: texTranche(), roughness: 0.9, side: THREE.DoubleSide });
const matPage = (side = THREE.FrontSide) => new THREE.MeshStandardMaterial({ color: PAPIER.clone(), roughness: 0.88, side, shadowSide: THREE.DoubleSide });

// Couverture, d'après la maquette : titre en haut à gauche, logo Blender en bas à droite, coupé par les bords.
const estClair = css => { const [r, g, b] = css.match(/\d+/g).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140; };
function dessinerLogo(g, cx, cy, R, corps, anneau, centre) {   // R = rayon extérieur de l'anneau ; y vers le haut
  const P = (x, y) => [cx + x * R, cy - y * R];
  g.save(); g.fillStyle = g.strokeStyle = corps; g.lineCap = 'round';
  for (const [de, a, e] of [[[0.9, 1.1], [-0.03, 2.13], 0.5], [[0.4, 1.05], [-1.95, 1.72], 0.52], [[-1.0, 0.95], [-3.0, 0.29], 0.66]]) {
    g.lineWidth = e * R; g.beginPath(); g.moveTo(...P(...de)); g.lineTo(...P(...a)); g.stroke();
  }
  g.beginPath(); g.arc(...P(-0.05, 0), 1.7 * R, 0, 2 * Math.PI); g.fill();
  g.strokeStyle = anneau; g.lineWidth = 0.4 * R; g.beginPath(); g.arc(...P(0, 0), 0.8 * R, 0, 2 * Math.PI); g.stroke();
  g.fillStyle = centre; g.beginPath(); g.arc(...P(0, 0), 0.6 * R, 0, 2 * Math.PI); g.fill();
  g.restore();
}
function grain(g, w, h, force) {   // grain de papier imprimé
  const n = document.createElement('canvas'); n.width = n.height = 256;
  const gn = n.getContext('2d'), d = gn.createImageData(256, 256);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() < 0.5 ? 0 : 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = Math.random() * 255 * force; }
  gn.putImageData(d, 0, 0); g.fillStyle = g.createPattern(n, 'repeat'); g.fillRect(0, 0, w, h);
}
function texturesCouverture(titre, sousTitre, petit, toile = TOILE_CSS, PX = 1000) {
  const w = Math.round((W + 2 * OV) * PX), h = Math.round((H + 2 * OV) * PX);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), fonce = !estClair(toile);
  g.fillStyle = toile; g.fillRect(0, 0, w, h);
  dessinerLogo(g, w - 0.295 * PX, h - 0.29 * PX, 0.23 * PX, fonce ? 'rgb(72,71,69)' : 'rgb(34,34,34)', fonce ? 'rgb(206,206,203)' : 'rgb(142,142,142)', fonce ? toile : 'rgb(17,17,17)');
  grain(g, w, h, fonce ? 0.09 : 0.05);
  const x0 = (OV + 0.13) * PX; let y = OV * PX + 0.30 * PX;
  const ecrire = (txt, style, taille, interligne, largeur, couleur) => {
    g.font = `${style} ${Math.round(taille * PX)}px ${POLICE}`; g.fillStyle = couleur; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    for (const para of txt.split('\n')) {
      let l = '';
      for (const mot of para.split(' ')) {
        const essai = l ? l + ' ' + mot : mot;
        if (l && g.measureText(essai).width > largeur * PX) { g.fillText(l, x0, y); y += taille * PX * interligne; l = mot; } else l = essai;
      }
      g.fillText(l, x0, y); y += taille * PX * interligne;
    }
  };
  const encre = fonce ? 'rgb(238,238,235)' : 'rgb(22,22,22)', gris = fonce ? 'rgb(150,150,146)' : 'rgb(95,95,92)';
  ecrire(titre, 'normal', 0.15, 1.13, 1.2, encre); y += 0.05 * PX;
  ecrire(sousTitre, 'normal', 0.064, 1.28, 0.95, encre); y += 0.035 * PX;
  if (petit) ecrire(petit, 'italic', 0.04, 1.35, 1.0, gris);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ANISO;
  return t;
}

// ---------------------------------------------------------------- le livre
const livre = new THREE.Group(); scene.add(livre);
function boite(x0, x1, y0, y1, z0, z1, mat, r = 0.004, parent = livre) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 2, r), mat);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}
// page posée : bande de NS segments qui suit le profil (cote = 1 à droite, -1 à gauche, en miroir)
function bandePage(cote, mat, parent) {
  const nV = (NS + 1) * 2, uv = new Float32Array(nV * 2), idx = [];
  for (let i = 0; i <= NS; i++) for (let j = 0; j < 2; j++) { const k = 2 * i + j; uv[2 * k] = cote > 0 ? i / NS : 1 - i / NS; uv[2 * k + 1] = j; }
  for (let i = 0; i < NS; i++) cote > 0 ? idx.push(2 * i, 2 * i + 2, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 1) : idx.push(2 * i, 2 * i + 3, 2 * i + 2, 2 * i, 2 * i + 1, 2 * i + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nV * 3), 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.frustumCulled = false; parent.add(m);
  return P => {   // P : profil
    const a = g.attributes.position.array;
    for (let i = 0; i <= NS; i++) a.set([cote * P.x[i], P.y[i], H / 2, cote * P.x[i], P.y[i], -H / 2], 6 * i);
    g.attributes.position.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere();
  };
}
// bloc de pages sous la page : flancs en tête et en pied, tranche, fond de reliure
function blocPages(cote, parent) {
  const nV = 2 * NS * 6 + 12, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nV * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(nV * 2), 2));
  const m = new THREE.Mesh(g, mTranche); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; parent.add(m);
  return P => {
    const a = g.attributes.position.array, u = g.attributes.uv.array; let n = 0;
    const v = (x, y, z, uu, vv) => { a.set([cote * x, y, z], 3 * n); u.set([uu, vv], 2 * n); n++; };
    const quad = (p, q, r, t) => { for (const w of [p, q, r, p, r, t]) v(...w); };
    for (const z of [H / 2, -H / 2]) for (let i = 0; i < NS; i++) {
      const x0 = P.x[i], x1 = P.x[i + 1], y0 = P.y[i] - 0.001, y1 = P.y[i + 1] - 0.001;
      quad([x0, 0, z, x0 / W, 0], [x1, 0, z, x1 / W, 0], [x1, y1, z, x1 / W, y1 * 4], [x0, y0, z, x0 / W, y0 * 4]);
    }
    const xe = P.x[NS], ye = P.y[NS] - 0.001, xs = P.x[0], ys = P.y[0] - 0.001;
    quad([xe, 0, H / 2, 0, 0], [xe, 0, -H / 2, 1, 0], [xe, ye, -H / 2, 1, ye * 4], [xe, ye, H / 2, 0, ye * 4]);
    quad([xs, 0, H / 2, 0, 0], [xs, 0, -H / 2, 1, 0], [xs, ys, -H / 2, 1, ys * 4], [xs, ys, H / 2, 0, ys * 4]);
    g.attributes.position.needsUpdate = true; g.attributes.uv.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere();
  };
}
boite(0, W + OV, -CB, 0, -H / 2 - OV, H / 2 + OV, mToile, 0.003);                 // plat arrière
const matPD = matPage(), matPG = matPage();
const majBlocD = blocPages(1, livre), majPageD = bandePage(1, matPD, livre);

// charnière de la couverture : plat avant + bloc gauche + page gauche tournent ensemble (0 = ouvert, -π = fermé)
const charniere = new THREE.Group(); charniere.position.y = HG; livre.add(charniere);
boite(-(W + OV), 0, -CB - HG, -HG, -H / 2 - OV, H / 2 + OV, mToile, 0.003, charniere);
const coteGauche = new THREE.Group(); coteGauche.position.y = -HG; charniere.add(coteGauche);
const majBlocG = blocPages(-1, coteGauche), majPageG = bandePage(-1, matPG, coteGauche);
// courbure des pages selon l'ouverture du livre (à plat une fois fermé)
const profD = profil(TR, B_D, 1), profG = profil(TL, B_G, 1);
let ouvertureCourbe = -1;
function majCourbure(k) {
  k = clamp(k, 0, 1); if (Math.abs(k - ouvertureCourbe) < 1e-4) return; ouvertureCourbe = k;
  profil(TR, B_D, k, profD); profil(TL, B_G, k, profG);
  majBlocD(profD); majPageD(profD); majBlocG(profG); majPageG(profG);
}
majCourbure(1);
const matCouv = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
{
  const g = new THREE.PlaneGeometry(W + 2 * OV, H + 2 * OV); g.rotateX(Math.PI / 2);   // face vers le bas (dessus une fois fermé)
  const uv = g.attributes.uv.array; for (let i = 0; i < uv.length; i++) uv[i] = 1 - uv[i];   // lisible une fois retournée
  const m = new THREE.Mesh(g, matCouv); m.position.set(-(W + OV) / 2, -CB - HG - 0.0009, 0);
  m.receiveShadow = true; charniere.add(m);
}
charniere.rotation.z = -Math.PI;

// sol sombre : la lumière du haut y dessine le halo ; loin de la tache, il se confond avec le fond (couleur FOND_SCENE)
const FOND_SCENE = 0x121211;
renderer.setClearColor(FOND_SCENE, 1);
{
  // envMap explicite à intensité 0 : sinon scene.environment éclairerait tout le sol et le halo disparaîtrait
  const mSol = new THREE.MeshStandardMaterial({ color: 0xb4b4b2, roughness: 1, metalness: 0, envMap: scene.environment, envMapIntensity: 0 });
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), mSol);
  sol.position.y = -CB - 0.001; sol.receiveShadow = true; scene.add(sol);
  scene.fog = new THREE.Fog(FOND_SCENE, 14, 30);   // l'horizon du sol se fond dans le fond
}

// feuille qui tourne : bande de NS segments ; recto = page droite, verso = page gauche suivante (u inversé)
const feuille = (() => {
  const nV = (NS + 1) * 2, pos = new THREE.BufferAttribute(new Float32Array(nV * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  const uvR = new Float32Array(nV * 2), uvV = new Float32Array(nV * 2), idx = [];
  for (let i = 0; i <= NS; i++) for (let j = 0; j < 2; j++) {
    const k = 2 * i + j;
    uvR[2 * k] = i / NS; uvV[2 * k] = 1 - i / NS; uvR[2 * k + 1] = uvV[2 * k + 1] = j;
  }
  for (let i = 0; i < NS; i++) idx.push(2 * i, 2 * i + 2, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 1);
  const gR = new THREE.BufferGeometry(), gV = new THREE.BufferGeometry();
  for (const [g, uv] of [[gR, uvR], [gV, uvV]]) { g.setAttribute('position', pos); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); }
  const matR = matPage(THREE.FrontSide), matV = matPage(THREE.BackSide);
  const recto = new THREE.Mesh(gR, matR), verso = new THREE.Mesh(gV, matV);
  const groupe = new THREE.Group(); groupe.add(recto, verso); groupe.visible = false; livre.add(groupe);
  for (const m of [recto, verso]) { m.castShadow = true; m.frustumCulled = false; }
  // φ(s) = θ + (1−λ)·ψ_droite(s) − λ·ψ_gauche(s) − 0,85·sin θ·s^1,4, avec λ = θ/π : posée, la feuille épouse
  // exactement la page courbée de droite (θ = 0) ou de gauche (θ = π) ; le bord libre traîne pendant le tour.
  function poser(theta) {
    const l = theta / Math.PI, ds = W / NS, a = pos.array;
    let x = lerp(X_RELIURE, -X_RELIURE, l), y = Y_RELIURE + 2 * EPS;
    for (let i = 0; i <= NS; i++) {
      a.set([x, y, H / 2, x, y, -H / 2], 6 * i);
      if (i === NS) break;
      const phi = theta + (1 - l) * PSI_D[i] - l * PSI_G[i] - LAG * Math.sin(theta) * Math.pow((i + 0.5) / NS, 1.4);
      x += ds * Math.cos(phi); y += ds * Math.sin(phi);
    }
    pos.needsUpdate = true; gR.computeVertexNormals();
    if (!gV.getAttribute('normal')) gV.setAttribute('normal', gR.getAttribute('normal'));
  }
  poser(0);
  return { groupe, matR, matV, poser };
})();

// ---------------------------------------------------------------- la rangée de livres (entretiens) derrière le livre ouvert
// Chaque livre (le principal et un par entretien) a une copie fermée, debout dans la rangée, dos vers le visiteur.
// Cliquer un dos : le livre ouvert se ferme et va se ranger, le livre choisi vient se poser à sa place et s'ouvre.
// Repère local d'une copie = celui du livre fermé (dos à x = 0, pages vers +x, plat avant en haut).
const LIVRES = [];          // { cle, principal, titre, role, toileCss, couleur, doubles, sommaire, proxy, k, survol, vol }
let livreCourant = null, transition = false, survole = null;
const S_RANGEE = 0.5, Z_RANGEE = -(H / 2 + OV) - 0.9, ECART_RANGEE = 0.02;
const EP_FERME = 2 * HG + 2 * CB;   // épaisseur du livre fermé (de -CB à 2·HG + CB)
const Q_DEBOUT = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
  new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0)));   // pages vers le fond, haut du livre en haut
const POSE_CENTRE = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(1, 1, 1) };
const cssCouleur = c => `rgb(${c.map(v => Math.round(v * 255)).join(',')})`;

function textureDos(L) {
  const lg = 4096, ht = Math.round(lg * (EP_FERME - 0.01) / (H + 2 * OV));
  const c = document.createElement('canvas'); c.width = lg; c.height = ht;
  const g = c.getContext('2d');
  g.fillStyle = L.toileCss; g.fillRect(0, 0, lg, ht);
  g.fillStyle = estClair(L.toileCss) ? 'rgb(22,22,22)' : 'rgb(238,238,235)';
  g.textBaseline = 'middle'; g.textAlign = 'center';
  const txt = nbsp(L.principal ? TITRE_LIVRE : 'Entretien avec ' + L.titre);
  let taille = ht * 0.5;
  g.font = `${taille}px ${POLICE}`;
  while (g.measureText(txt).width > lg * 0.9) { taille *= 0.93; g.font = `${taille}px ${POLICE}`; }
  g.fillText(txt, lg * 0.5, ht * 0.53);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ANISO;
  return t;
}
function texteCouverture(L) {
  if (L.principal) return ['Le design\navec blender', 'Créer avec les logiciels libres : enquête auprès des designers', LIVRE.auteurs.split(' - ').map(n => n.replace(/ /g, '\u00a0')).join('\u00a0- ')];   // noms insécables, coupure après un tiret
  return ['Entretien avec\n' + L.titre, 'Transcription', L.role];
}
function construireCopie(L) {
  const g = new THREE.Group(); g.visible = false; g.userData.livre = L; scene.add(g);
  const toile = new THREE.MeshStandardMaterial({ color: L.couleur, roughness: 0.75 });
  boite(0, W + OV, -CB, 0, -H / 2 - OV, H / 2 + OV, toile, 0.003, g);                    // plat arrière
  boite(0.012, W, 0, 2 * HG, -H / 2, H / 2, mTranche, 0.003, g);                        // bloc des pages
  boite(0, W + OV, 2 * HG, 2 * HG + CB, -H / 2 - OV, H / 2 + OV, toile, 0.003, g);      // plat avant
  boite(-0.014, 0.004, -CB, 2 * HG + CB, -H / 2 - OV, H / 2 + OV, toile, 0.006, g);     // dos
  const tc = texturesCouverture(...texteCouverture(L).map(nbsp), L.toileCss, 380);
  const couv = new THREE.Mesh(new THREE.PlaneGeometry(W + 2 * OV, H + 2 * OV).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: tc, roughness: 0.85, metalness: 0 }));
  couv.position.set((W + OV) / 2, 2 * HG + CB + 0.0009, 0); g.add(couv);
  const dos = new THREE.Mesh(new THREE.PlaneGeometry(H + 2 * OV, EP_FERME - 0.01).rotateY(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: textureDos(L), roughness: 0.8, metalness: 0 }));
  dos.position.set(-0.0145, HG, 0); g.add(dos);
  L.proxy = g;
}
// place de chaque livre dans la rangée (les plus épais sont les plus longs)
function largeurRangee() { return LIVRES.reduce((a, L) => a + EP_FERME * S_RANGEE * L.k + ECART_RANGEE, -ECART_RANGEE); }
function poseRangee(L, out) {
  let x = -largeurRangee() / 2;
  for (const M of LIVRES) { if (M === L) break; x += EP_FERME * S_RANGEE * M.k + ECART_RANGEE; }
  const i = LIVRES.indexOf(L), lacet = Math.sin(i * 12.9898) * 0.012;   // un rien de désordre, sans que les livres voisins se touchent
  out.p.set(x + CB * S_RANGEE * L.k, -CB + (H / 2 + OV) * S_RANGEE, Z_RANGEE - 0.014 * S_RANGEE + 0.12 * L.survol);
  out.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), lacet).multiply(Q_DEBOUT);
  out.s.set(S_RANGEE, S_RANGEE * L.k, S_RANGEE);
  return out;
}
const poseTmp = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
const poseDevant = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
// Trajet entre la rangée et la table, pensé pour ne traverser ni les autres livres ni la table :
// 1) le livre glisse tout droit hors de la rangée (comme on le tire d'une étagère) jusqu'à ce que ses pages soient dégagées ;
// 2) il monte et vient vers le visiteur, encore debout et petit ;
// 3) loin de la rangée, il se couche ; 4) il grandit en se posant sur la table.
// On pilote le centre du livre (et non son dos) pour que la rotation se fasse sur place. Le retour suit le même trajet à l'envers.
const RECUL_RANGEE = (W + OV) * S_RANGEE + 0.1;   // profondeur d'un livre debout + marge
const PART_GLISSE = 0.3;                           // part du trajet passée à glisser dans la rangée
const CENTRE_LOCAL = new THREE.Vector3((W + OV - 0.014) / 2, HG, 0);   // centre du livre fermé dans son repère
const lisse = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const courbeVol = new THREE.CatmullRomCurve3([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], false, 'centripetal');
const vTmp = new THREE.Vector3();
function centreDe(pose, out) { return out.copy(CENTRE_LOCAL).multiply(pose.s).applyQuaternion(pose.q).add(pose.p); }
function poseVol(L, v, k, out) {
  const rang = poseRangee(L, poseTmp);
  poseDevant.p.copy(rang.p); poseDevant.p.z += RECUL_RANGEE; poseDevant.q.copy(rang.q); poseDevant.s.copy(rang.s);
  const u = v.versRangee ? 1 - k : k;   // 0 : dans la rangée, 1 : sur la table
  if (u <= PART_GLISSE) {
    out.p.lerpVectors(rang.p, poseDevant.p, doux(u / PART_GLISSE)); out.q.copy(rang.q); out.s.copy(rang.s);
    return out;
  }
  const e = doux((u - PART_GLISSE) / (1 - PART_GLISSE));
  const [p0, p1, p2, p3] = courbeVol.points;
  centreDe(poseDevant, p0); centreDe(POSE_CENTRE, p3);
  p1.set(p0.x, 0.80 + v.haut * 0.3, -0.12);                       // en haut, en avant de la rangée, encore debout
  p2.set(lerp(p0.x, p3.x, 0.75), 0.62 + v.haut * 0.3, 0.02);       // couché, au-dessus de sa place
  courbeVol.getPoint(e, vTmp);
  out.q.slerpQuaternions(poseDevant.q, POSE_CENTRE.q, lisse(0.3, 0.68, e));
  out.s.lerpVectors(poseDevant.s, POSE_CENTRE.s, lisse(0.62, 1, e));
  out.p.copy(CENTRE_LOCAL).multiply(out.s).applyQuaternion(out.q).negate().add(vTmp);   // origine = centre − R·(s ⊙ centre local)
  return out;
}
const poseCourante = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
function animerRangee(dt, now) {
  for (const L of LIVRES) {
    const g = L.proxy; if (!g || !g.visible) continue;
    L.survol = lerp(L.survol, L === survole && !transition ? 1 : 0, 1 - Math.exp(-dt * 10));
    const v = L.vol, k = v ? clamp((now - v.t0) / v.duree, 0, 1) : 0;
    const r = v ? poseVol(L, v, k, poseCourante) : poseRangee(L, poseCourante);
    g.position.copy(r.p); g.quaternion.copy(r.q); g.scale.copy(r.s);
    if (v && k >= 1) { L.vol = null; v.fin && v.fin(); }
  }
}
const prochaineImage = () => new Promise(r => requestAnimationFrame(r));
async function attendre(cond) { while (!cond()) await prochaineImage(); }

async function changerLivre(cle) {
  const nouveau = LIVRES.find(L => L.cle === cle);
  if (!nouveau || nouveau === livreCourant || transition) return;
  fermerPanneaux(); sortirLecture(); leverCoin(null);
  transition = true; survole = null; majEtiquette(null);
  await attendre(() => !tour && !occupe);
  if (pos >= 0) { aller(-1, false, true); await attendre(() => !tour && !occupe && pos === -1); }
  cacherObjet();
  await attendre(() => objet.etat === 'cache');
  // le livre fermé est remplacé par sa copie, qui part se ranger ; le livre choisi quitte la rangée
  // l'ancien livre a fini de voler quand le nouveau commence à sortir : ils ne se croisent jamais en l'air
  const ancien = livreCourant, t0 = performance.now(), duree = 1700 / VITESSE;
  livre.visible = false;
  ancien.proxy.position.copy(POSE_CENTRE.p); ancien.proxy.quaternion.identity(); ancien.proxy.scale.set(1, 1, 1);
  ancien.proxy.visible = true;
  ancien.vol = { versRangee: true, t0, duree, haut: 0.45 };
  await new Promise(fin => { nouveau.vol = { versRangee: false, t0: t0 + duree * (1 - PART_GLISSE), duree, haut: 0.45, fin }; });
  nouveau.proxy.visible = false;
  installerLivre(nouveau);
  livre.visible = true;
  transition = false;
  dejaRangee = true;
  apresDeplacement();
  setTimeout(() => aller(0), 250 / VITESSE);
}
// le livre L devient le livre ouvert sur la table (couverture fermée)
function installerLivre(L) {
  livreCourant = L;
  DOUBLES = L.principal ? L.doubles.slice(0, NB_DOUBLES_MAX) : L.doubles; N = DOUBLES.length;
  pos = -1; tour = null;
  for (const M of LIVRES) {
    if (M.proxy) M.proxy.visible = M !== L;
    if (M !== L && !M.principal && M.tc) { M.tc.dispose(); M.tc = null; }   // une seule grande couverture d'entretien en mémoire
  }
  if (!L.tc) L.tc = texturesCouverture(...texteCouverture(L).map(nbsp), L.toileCss);
  matCouv.map = L.tc; matCouv.needsUpdate = true;
  mToile.color.copy(L.couleur);
  const [l1, l2] = L.principal ? ['Le design', 'avec blender'] : ['Entretien avec', nbsp(L.titre)];
  $('marque').replaceChildren(l1, document.createElement('br'), l2);
  $('sous-marque').hidden = L.principal;
  $('btn-principal').hidden = L.principal;
  construireSommaire();
  poserRepos(-1);
}

// ---------------------------------------------------------------- textures des pages (chargement progressif)
const ECH_PAGE = 1;   // pleine résolution partout : les pages se lisent de près
const textures = new Map();   // url -> { promesse, tex }
function texturePage(url) {
  let e = textures.get(url);
  if (!e) {
    e = { tex: null };
    e.promesse = new Promise((ok, ko) => {
      const img = new Image(); img.decoding = 'async';
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * ECH_PAGE); c.height = Math.round(img.height * ECH_PAGE);
        const g = c.getContext('2d'); g.fillStyle = PAPIER_CSS; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);   // texte sur fond transparent posé sur le papier
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ANISO;
        e.tex = t; ok(t);
      };
      img.onerror = ko; img.src = 'assets/' + url + VERSION;
    });
    e.promesse.catch(() => textures.delete(url));
    textures.set(url, e);
  }
  return e.promesse;
}
function poserPage(mat, url) {
  mat.userData.url = url;
  const appliquer = tex => {
    if (mat.userData.url !== url) return;
    const avait = !!mat.map; mat.map = tex; mat.color.copy(tex ? new THREE.Color(1, 1, 1) : PAPIER);
    if (avait !== !!tex) mat.needsUpdate = true;
  };
  const e = url && textures.get(url);
  if (!url) return appliquer(null);
  if (e && e.tex) return appliquer(e.tex);
  appliquer(null); texturePage(url).then(appliquer, () => {});
}

// ---------------------------------------------------------------- objets 3D
// .glb compressés en Draco par export_web.py ; le décodeur vient du même CDN que Three.js
const chargeur = new GLTFLoader().setDRACOLoader(
  new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/'));
const modeles = new Map();   // clé -> promesse de { racine, pilotes, anim }
const chargerGlb = cle => chargeur.loadAsync(`assets/modeles/${cle}.glb${VERSION}`).then(g => g.scene);
function modele(cle) {
  if (!modeles.has(cle)) {
    const p = chargerGlb(cle).then(async racine => {
      // miniatures (conclusion) : le plateau porte des repères Mini_<clé> où l'on pose une copie de chaque modèle
      const reperes = [];
      racine.traverse(o => { if (o.name.startsWith('Mini_') && !o.isMesh && !o.children.some(c => c.isMesh)) reperes.push(o); });
      await Promise.all(reperes.map(r => chargerGlb(r.name.slice(5)).then(m => r.add(m), () => {})));
      racine.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      const a = ANIMATIONS[cle];
      return { racine, pilotes: preparerPilotes(racine, LIVRE.pilotes?.[cle] || []), anim: a ? a(racine) : null };
    });
    p.catch(err => { console.warn('Modèle introuvable :', cle, err); modeles.delete(cle); });
    modeles.set(cle, p);
  }
  return modeles.get(cle);
}
function libererModele(cle) {
  const p = modeles.get(cle); if (!p) return;
  modeles.delete(cle);
  p.then(({ racine }) => racine.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    for (const m of [].concat(o.material)) { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); }
  }), () => {});
}

// Pilotes Blender (expressions exportées par export_web.py) rejoués à 24 images/s.
// Les valeurs sont en convention Blender (z-haut) : position (x, y, z) -> (x, z, -y), rotation Euler XYZ -> quaternion converti.
function compilerExpr(expr) {
  const js = expr.replace(/\(((?:[^()]|\([^()]*\))*)\)\/\/1/g, 'Math.floor($1)');   // (…)//1 de Python
  try { return new Function('frame', 'const sin=Math.sin,cos=Math.cos,abs=Math.abs,max=Math.max,min=Math.min,pi=Math.PI;return +(' + js + ');'); }
  catch { console.warn('Pilote ignoré :', expr); return null; }
}
function preparerPilotes(racine, liste) {
  const parNoeud = new Map(), mats = [];
  for (const p of liste) {
    const f = compilerExpr(p.expr); if (!f) continue;
    if (p.materiau) {
      racine.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.name === p.materiau) mats.push({ m, f }); });
      continue;
    }
    const nom = THREE.PropertyBinding.sanitizeNodeName(p.nom);
    if (!parNoeud.has(nom)) parNoeud.set(nom, { base: p.base, pilotes: [], noeuds: racine.getObjectsByProperty('name', nom) });
    parNoeud.get(nom).pilotes.push({ chemin: p.chemin, index: p.index, f });
  }
  const noeuds = [...parNoeud.values()].filter(e => e.noeuds.length);
  if (!noeuds.length && !mats.length) return null;
  const eul = new THREE.Euler(), q = new THREE.Quaternion();
  return frame => {
    for (const e of noeuds) {
      const L = [...e.base.loc], R = [...e.base.rot], S = [...e.base.echelle], fait = {};
      for (const p of e.pilotes) {
        const tab = p.chemin === 'location' ? L : p.chemin === 'rotation_euler' ? R : p.chemin === 'scale' ? S : null;
        if (tab) { tab[p.index] = p.f(frame); fait[p.chemin] = true; }
      }
      if (fait.rotation_euler) { eul.set(R[0], R[1], R[2], 'ZYX'); q.setFromEuler(eul); }   // Euler XYZ de Blender = ordre ZYX de Three
      for (const n of e.noeuds) {
        if (fait.location) n.position.set(L[0], L[2], -L[1]);
        if (fait.rotation_euler) n.quaternion.set(q.x, q.z, -q.y, q.w);
        if (fait.scale) n.scale.set(S[0], S[2], S[1]);
      }
    }
    for (const { m, f } of mats) m.emissiveIntensity = f(frame);
  };
}

// Animations écrites à la main, plus fines que le pilote Blender : fn(racine) -> tick(t)
const ANIMATIONS = {
  plan(racine) {   // le petit pion monte l'escalier, marche après marche, puis recommence
    const pion = racine.getObjectByName('Marcheur');
    const xs = [0, 1, 2, 3].map(i => racine.getObjectByName('Marche_' + i)?.position.x);
    if (!pion || xs.some(x => x === undefined)) return null;
    const base = pion.position.clone(), MARCHE = 0.12, SAUT = 0.75;
    return t => {
      const u = t % 4.6; let x, y = base.y, s = 1;
      if (u < 3 * SAUT) {
        const i = Math.floor(u / SAUT), f = clamp((u - i * SAUT) / (SAUT * 0.6), 0, 1), e = doux(f);
        x = lerp(xs[i], xs[i + 1], e); y = base.y + MARCHE * (i + e) + 0.07 * Math.sin(Math.PI * f);
      } else if (u < 3.8) { x = xs[3]; y = base.y + 3 * MARCHE; }
      else if (u < 4.1) { x = xs[3]; y = base.y + 3 * MARCHE; s = 1 - (u - 3.8) / 0.3; }
      else { x = xs[0]; s = (u - 4.1) / 0.5; }
      pion.position.set(x, y, base.z); pion.scale.setScalar(Math.max(rebondSortie(clamp(s, 0, 1)), 0.001));
    };
  },
};

// support (pop) > pivot (rotation par le visiteur) > flot (flottement) > modèle
const support = new THREE.Group(); support.position.set(OBJ_X, hauteurA(PROFIL_D, OBJ_X) + 0.006, OBJ_Z); support.scale.setScalar(0.0001);
// support (pop) > appui (soulève l'objet pour qu'il ne traverse pas la page) > pivot (rotation) > flot > modèle
const appui = new THREE.Group(), pivot = new THREE.Group(), flot = new THREE.Group();
support.add(appui); appui.add(pivot); pivot.add(flot); livre.add(support);
// Chaque image : on mesure le point le plus bas de l'objet et on le remonte juste au-dessus de la page si besoin.
const boiteObjet = new THREE.Box3(), SOL_OBJET = Y_CRETE + 0.003;   // la crête de la page, près de la reliure
function garderAuDessusDeLaPage(dt) {
  const ech = support.scale.x;
  if (!objet.courant || ech < 0.05) return;
  support.updateMatrixWorld(true);
  boiteObjet.setFromObject(flot);
  if (boiteObjet.isEmpty()) return;
  const yBas = boiteObjet.min.y - livre.position.y;
  const but = Math.max(0, appui.position.y + (SOL_OBJET - yBas) / ech);   // hauteur minimale sans traverser
  // on remonte tout de suite, on redescend en douceur quand l'objet revient à sa position
  appui.position.y = but > appui.position.y ? but : lerp(appui.position.y, but, 1 - Math.exp(-dt * 8));
}
const objet = { cle: null, courant: null, etat: 'cache', anim: null, vy: 0 };

function animerEchelle(de, vers, duree, ease, fin) {
  objet.anim = { de, vers, t0: performance.now(), duree: duree * 1000 / VITESSE, ease, fin };
}
function cacherObjet() {
  if (objet.etat === 'cache' || objet.etat === 'sortie') return;
  objet.etat = 'sortie';
  animerEchelle(support.scale.x, 0.0001, 0.32, rebondEntree, () => { objet.etat = 'cache'; });
}
async function montrerObjet(dp) {
  const cle = DOUBLES[dp]?.obj; if (!cle) return;
  let m; try { m = await modele(cle); } catch { return; }
  if (pos !== dp || tour || objet.etat === 'entree' || objet.etat === 'visible') return;
  if (objet.courant !== m) { if (objet.courant) flot.remove(objet.courant.racine); flot.add(m.racine); objet.courant = m; objet.cle = cle; }
  pivot.rotation.set(0, 0, 0); appui.position.y = 0; objet.vy = 0;
  objet.etat = 'entree';
  animerEchelle(0.0001, 1, 0.8, rebondSortie, () => { objet.etat = 'visible'; });
}

// ---------------------------------------------------------------- état du livre
let LIVRE, DOUBLES = [], N = 0;
let pos = -1;       // -1 : couverture fermée ; sinon index de la double page ouverte
let tour = null;    // tour de page en cours

function poserRepos(p) {
  const d = DOUBLES[Math.max(p, 0)];
  poserPage(matPG, d.left); poserPage(matPD, d.right);
  charniere.rotation.z = p < 0 ? -Math.PI : 0;
  majCourbure(p < 0 ? 0 : 1);
  feuille.groupe.visible = false;
}

// Un tour va de la double page `de` à `vers` (-1 = couverture). θ : 0 = posé à droite, π = posé à gauche.
function preparerTour(de, vers) {
  const sens = vers > de ? 1 : -1;
  const t = { de, vers, sens, theta: sens > 0 ? 0 : Math.PI, couverture: de < 0 || vers < 0, anim: null, glisse: false, coin: false };
  if (t.couverture) {
    const d = DOUBLES[Math.max(de, vers)];
    poserPage(matPG, d.left); poserPage(matPD, d.right);
  } else {
    const a = DOUBLES[Math.min(de, vers)], b = DOUBLES[Math.max(de, vers)];
    poserPage(feuille.matR, a.right); poserPage(feuille.matV, b.left);
    poserPage(matPG, sens > 0 ? DOUBLES[de].left : DOUBLES[vers].left);
    poserPage(matPD, sens > 0 ? DOUBLES[vers].right : DOUBLES[de].right);
    feuille.groupe.visible = true;
  }
  appliquerTheta(t);
  return t;
}
function appliquerTheta(t) {
  if (t.couverture) { charniere.rotation.z = t.theta - Math.PI; majCourbure(Math.pow(t.theta / Math.PI, 0.6)); }
  else feuille.poser(t.theta);
}
function animerTheta(t, vers, duree, ease = doux, delai = 0, fin) {
  t.anim = { de: t.theta, vers, t0: performance.now() + delai * 1000, duree: duree * 1000 / VITESSE, ease, fin };
}
function finirTour(complet) {
  const t = tour; tour = null;
  pos = complet ? t.vers : t.de;
  if (complet) nbTours++;
  poserRepos(pos);
  apresDeplacement();
}

function texturesDe(dp) { const d = DOUBLES[dp]; return d ? [d.left, d.right] : []; }
async function aller(vers, rapide = false, interne = false, enLecture = false) {
  vers = clamp(vers, -1, N - 1);
  if (vers === pos || occupe || (transition && !interne)) return;
  if (!enLecture) sortirLecture();
  if (tour && !tour.coin) return;
  occupe = true;
  // les textures nécessaires sont normalement préchargées ; sinon on les attend
  await Promise.allSettled([...texturesDe(pos), ...texturesDe(vers)].map(texturePage));
  // un coin soulevé au survol laisse la place au vrai tour, sans à-coup
  const theta = tour && tour.coin && tour.vers === vers ? tour.theta : null;
  tour = null;
  cacherObjet();
  tour = preparerTour(pos, vers);
  if (theta !== null) { tour.theta = theta; appliquerTheta(tour); }
  if (enLecture && lecture.actif) suivreTour(vers, tour.sens);
  const duree = rapide ? 0.55 : (tour.couverture ? 1.15 : 0.95);
  animerTheta(tour, tour.sens > 0 ? Math.PI : 0, duree, doux, rapide ? 0 : 0.12, () => finirTour(true));
  occupe = false;
}
let occupe = false, dejaOuvert = false, dejaLu = false, dejaZoome = false, dejaRangee = false, nbTours = 0;
const TACTILE = matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------- caméra
const DIR_CAM = new THREE.Vector3(0, 0.36, 1).normalize();     // vue très basse (~20°), comme la maquette : on voit la perspective du livre ouvert
const RECUL_CAM = 1.3;   // la caméra se tient plus loin que le cadrage le plus serré (1 = livre au ras des barres)
const DIR_CAM_PORTRAIT = new THREE.Vector3(0, 1.1, 1).normalize();   // téléphone : un peu plus haut, sinon la page est trop petite
const DIR_LECT = new THREE.Vector3(0, 1, 0.22).normalize();     // lecture : presque à la verticale de la page
const Y_LECT = (Y_D + Y_G) / 2;
const Y_COUV = 2 * HG + CB;   // dessus de la couverture, livre fermé
// surface lue de près : page gauche, page droite, ou couverture (livre fermé)
function surfaceLue() {
  if (lecture.page === 'couverture') return { x0: 0, x1: W + OV, z: H / 2 + OV, y: Y_COUV };
  return lecture.page === 'gauche' ? { x0: -W, x1: 0, z: H / 2, y: Y_LECT } : { x0: 0, x1: W, z: H / 2, y: Y_LECT };
}
const cible = new THREE.Vector3(), camPos = new THREE.Vector3();
let ouvertureCam = 0;
// Cadrage : on cherche la distance la plus courte où tous les coins du livre tiennent entre les barres.
const camTest = new THREE.PerspectiveCamera(), coin = new THREE.Vector3();
function cadrage(ouv, sortie) {
  // en portrait (téléphone), le livre ouvert entier serait minuscule : on cadre la page droite
  const portrait = camera.aspect < 0.8, dir = portrait ? DIR_CAM_PORTRAIT : DIR_CAM;
  const x0 = lerp(0, portrait ? -0.18 : -(W + OV), ouv), x1 = W + OV, z = H / 2 + OV;
  const rangee = LIVRES.length > 1 && !portrait;   // la rangée de livres derrière reste dans le champ
  const c = new THREE.Vector3((x0 + x1) / 2, rangee ? 0.25 : 0.1, rangee ? -0.42 : 0.06);
  const haut = 1 - 2 * 64 / innerHeight, bas = -1 + 2 * 78 / innerHeight, cote = 1 - 2 * 14 / innerWidth;
  camTest.fov = camera.fov; camTest.aspect = camera.aspect; camTest.updateProjectionMatrix();
  const points = [];
  for (const x of [x0, x1]) for (const zz of [-z, z]) for (const y of [-CB, 0.3]) points.push([x, y, zz]);
  if (rangee) {
    const lr = largeurRangee() / 2, yh = -CB + (H + 2 * OV) * S_RANGEE;
    for (const x of [-lr, lr]) for (const zz of [Z_RANGEE, Z_RANGEE - (W + OV) * S_RANGEE]) points.push([x, yh, zz]);
  }
  const tient = d => {
    camTest.position.copy(c).addScaledVector(dir, d); camTest.lookAt(c); camTest.updateMatrixWorld();
    for (const [x, y, zz] of points) {
      coin.set(x, y, zz).project(camTest);
      if (Math.abs(coin.x) > cote || coin.y > haut || coin.y < bas) return false;
    }
    return true;
  };
  // distance la plus courte qui tient, puis on recentre verticalement la cible entre les barres et on recommence
  // (la vue basse rend le cadrage asymétrique : sans ça, un grand vide resterait en bas de l'écran)
  let b = 30; const haut2 = new THREE.Vector3();
  for (let essai = 0; essai < 4; essai++) {
    let a = 1; b = 30;
    for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (tient(m)) b = m; else a = m; }
    tient(b);
    let yMin = Infinity, yMax = -Infinity;
    for (const [x, y, zz] of points) { coin.set(x, y, zz).project(camTest); yMin = Math.min(yMin, coin.y); yMax = Math.max(yMax, coin.y); }
    const ecart = (yMin + yMax) / 2 - (haut + bas) / 2;
    haut2.setFromMatrixColumn(camTest.matrixWorld, 1);
    c.addScaledVector(haut2, ecart * b * Math.tan(THREE.MathUtils.degToRad(camTest.fov / 2)));
  }
  let a = 1; b = 30;
  for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (tient(m)) b = m; else a = m; }
  sortie.cible.copy(c); sortie.pos.copy(c).addScaledVector(dir, b * RECUL_CAM);
}
const cadre = { cible: new THREE.Vector3(), pos: new THREE.Vector3() };
// La caméra réelle (posR, cibleR) reste devant la table. En lecture, c'est le livre qui vient vers elle : `camPos` et `cible`
// disent comment le livre est vu (caméra virtuelle, dans le repère du livre posé sur la table), et on place le livre pour obtenir cette vue.
const cibleR = new THREE.Vector3(), posR = new THREE.Vector3();
const camVue = new THREE.PerspectiveCamera(), camPointeur = new THREE.PerspectiveCamera();   // camPointeur : caméra réelle vue depuis le livre
const mLivre = new THREE.Matrix4(), IDENTITE = new THREE.Matrix4();
function poserLivre(m) { m.decompose(livre.position, livre.quaternion, livre.scale); livre.updateMatrixWorld(true); }
function placerCamera() {
  camera.position.copy(posR); camera.lookAt(cibleR); camera.updateMatrixWorld();
  if (camPos.distanceToSquared(posR) + cible.distanceToSquared(cibleR) < 1e-8) mLivre.identity();
  else {
    camVue.position.copy(camPos); camVue.lookAt(cible); camVue.updateMatrixWorld();
    mLivre.copy(camVue.matrixWorld).invert().premultiply(camera.matrixWorld);
    // Un coin passerait sous le sol ? On rapproche le livre de la caméra en le réduisant d'autant : l'image ne change pas.
    let bas = Infinity;
    for (const x of [pos < 0 && !tour ? 0 : -(W + OV), W + OV]) for (const z of [-H / 2 - OV, H / 2 + OV]) bas = Math.min(bas, coin.set(x, -CB, z).applyMatrix4(mLivre).y);
    const e = Math.min(1, (posR.y + CB) / (posR.y - bas));
    if (e > 0 && e < 1) mLivre.premultiply(mEchelle.makeScale(e, e, e).setPosition(posR.x * (1 - e), posR.y * (1 - e), posR.z * (1 - e)));
  }
  poserLivre(mLivre);
  camPointeur.projectionMatrix.copy(camera.projectionMatrix); camPointeur.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  camPointeur.matrixWorld.copy(mLivre).invert().multiply(camera.matrixWorld);
}
const mEchelle = new THREE.Matrix4();

function redimensionner() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', () => { redimensionner(); mesurerTitre(); });

// ---------------------------------------------------------------- lecture : la caméra s'approche d'une page ou d'un objet
// Clic sur une page : vue d'ensemble de la page ; à la souris, la caméra suit le curseur (souris en haut = haut de la page).
// Clic sur l'objet 3D : la caméra le cadre de biais. Molette (ou pincer) : zoom.
// Au doigt : glisser pour se déplacer. Échap, double-clic ou dézoom maximal maintenu : retour au livre.
const DIR_OBJ = new THREE.Vector3(0, 0.85, 1).normalize();   // objets : vus de biais, pour garder le relief
const lecture = { actif: false, mode: 'page', page: 'droite', dir: DIR_LECT, cible: new THREE.Vector3(), centre: new THREE.Vector3(), dist: 1,
  depuis: 0, butee: 0, souris: !TACTILE, sx: innerWidth / 2, sy: innerHeight / 2, rayon: 0.3, dFit: 2 };
const tanFov = () => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
const distPourPxu = pxu => innerHeight / (2 * tanFov() * pxu);   // distance où 1 unité = pxu pixels CSS
// Marge réservée au titre du site, du côté de la page lue (à gauche pour la page de gauche et la couverture, à droite pour la page de droite).
// Sur un écran étroit il n'y a pas la place : le titre reste au-dessus de la page.
const etroit = () => innerWidth < 700;
let margeTitre = 0;
function mesurerTitre() { const r = $('marque').parentElement.getBoundingClientRect(); margeTitre = r.width + Math.min(r.left, innerWidth - r.right) + 32; document.body.style.setProperty('--largeur-titre', r.width + 'px'); }
const largeurLecture = () => etroit() ? innerWidth - 24 : innerWidth - margeTitre - 24;
const aDroite = () => lecture.page === 'droite';
function xLecture() {   // la page est centrée dans la place qui reste à côté du titre
  const S = surfaceLue(), pxu = distPourPxu(1) / lecture.dist;
  return (S.x0 + S.x1) / 2 + (aDroite() ? 1 : -1) * (margeTitre - 24) / 2 / pxu;
}
function bornesLecture() {
  if (lecture.mode !== 'page') return { dMin: lecture.rayon * (lecture.mode === 'rangee' ? 0.5 : 1.4), dMax: lecture.dFit * 1.5 };
  const pxuMin = Math.min(largeurLecture() / W, (innerHeight - 150) / H);   // la page entière tient à l'écran
  // zoom maximal : la page remplit toute la largeur à côté du titre, sans passer dessous
  return { dMin: distPourPxu(etroit() ? 1800 : largeurLecture() / (W + OV)), dMax: distPourPxu(pxuMin) };
}
function bornerCible(c) {
  const S = surfaceLue();
  c.x = etroit() ? clamp(c.x, Math.min(S.x0, -W), Math.max(S.x1, W)) : xLecture(); c.z = clamp(c.z, -S.z, S.z); c.y = S.y; return c;
}
function commencerLecture(mode) {
  leverCoin(null);
  lecture.mode = mode; lecture.dir = mode === 'objet' ? DIR_OBJ : mode === 'rangee' ? DIR_RANGEE : DIR_LECT;
  lecture.actif = true; lecture.depuis = performance.now(); lecture.butee = 0; dejaLu = true;
  canvas.style.cursor = '';
  majInterface();
}
function entrerLecture(p) {
  if (tour && !tour.coin) return;
  if (tour) { tour = null; poserRepos(pos); }
  lecture.mode = 'page'; lecture.page = pos < 0 ? 'couverture' : p.x < 0 ? 'gauche' : 'droite';
  const S = surfaceLue(); planLecture.constant = -S.y;
  const { dMin, dMax } = bornesLecture();
  // vue assez large : environ les quatre cinquièmes de la hauteur de la page à l'écran (la couverture entière)
  const couv = lecture.page === 'couverture';
  lecture.dist = clamp(distPourPxu(Math.min((innerHeight - 110) / (2 * S.z * (couv ? 1 : 0.8)), (etroit() ? (innerWidth - 40) * (couv ? 1 : 1.6) : largeurLecture()) / (S.x1 - S.x0))), dMin, dMax);
  bornerCible(lecture.cible.set((S.x0 + S.x1) / 2, S.y, couv ? 0 : p.z));
  commencerLecture('page');
}
function entrerLectureObjet() {
  if (pos < 0 || tour || objet.etat !== 'visible') return;
  poserLivre(IDENTITE);   // mesure dans le repère du livre posé
  const boite3 = new THREE.Box3().setFromObject(flot); poserLivre(mLivre);
  if (boite3.isEmpty()) return;
  const sph = boite3.getBoundingSphere(new THREE.Sphere());
  const v = THREE.MathUtils.degToRad(camera.fov / 2) * (1 - 150 / innerHeight), h = Math.atan(tanFov() * camera.aspect);
  lecture.rayon = sph.radius;
  lecture.dFit = sph.radius / Math.sin(Math.min(v, h)) * 1.1;
  lecture.dist = lecture.dFit;
  lecture.page = 'droite';
  if (!etroit()) sph.center.x += Math.max(0, (W + OV - sph.center.x) - (innerWidth / 2 - margeTitre) * lecture.dist / distPourPxu(1));   // bord de la page à gauche du titre
  lecture.cible.copy(sph.center); lecture.centre.copy(sph.center);
  commencerLecture('objet');
}
// Rangée de livres : un premier clic sur un dos cadre toute la rangée ; un second clic sur un dos ouvre ce livre.
const DIR_RANGEE = new THREE.Vector3(0, 0.3, 1).normalize();
function entrerLectureRangee() {
  if (tour && !tour.coin) return;
  const proxies = LIVRES.filter(L => L.proxy.visible && !L.vol).map(L => L.proxy);
  if (!proxies.length) return;
  const b = new THREE.Box3(); for (const o of proxies) b.expandByObject(o);
  const centre = b.getCenter(new THREE.Vector3()), taille = b.getSize(new THREE.Vector3());
  const v = THREE.MathUtils.degToRad(camera.fov / 2), tv = Math.tan(v) * (1 - 180 / innerHeight), th = Math.tan(v) * camera.aspect * (1 - 60 / innerWidth);
  lecture.rayon = Math.max(taille.x, taille.y) / 2;
  lecture.dFit = (Math.max((taille.x / 2) / th, (taille.y / 2) / tv) + taille.z / 2) * 1.04;   // au plus près : les titres des dos se lisent
  lecture.dist = lecture.dFit;
  centre.y -= taille.y * 0.07;   // la vue plonge un peu : on vise plus bas pour centrer les dos entre les barres
  lecture.cible.copy(centre); lecture.centre.copy(centre);
  cacherObjet();   // l'objet de la page passerait devant la rangée
  commencerLecture('rangee');
}
// Tourner la page sans quitter la lecture de près : la vue passe sur la page où la lecture reprend
// (page de gauche en avançant ; en reculant, page de droite si elle porte du texte).
const RECUL_TOUR = 2.1;   // distance minimale pendant le tour : la feuille (1,4 de haut) ne traverse pas la caméra
const pageDeTexteADroite = dp => dp >= 0 && !DOUBLES[dp].obj && !!DOUBLES[dp].right;
function viserPage(page) {
  lecture.page = page; lecture.depuis = performance.now(); lecture.butee = 0;
  const S = surfaceLue(), { dMin, dMax } = bornesLecture(); planLecture.constant = -S.y;
  lecture.dist = clamp(lecture.dist, dMin, dMax);
  const demi = Math.min(S.z, lecture.dist * tanFov() * (1 - 140 / innerHeight));
  bornerCible(lecture.cible.set((S.x0 + S.x1) / 2, S.y, page === 'couverture' ? 0 : demi - S.z));   // haut de la page
  majInterface();
}
function suivreTour(vers, sens) {
  if (lecture.mode === 'objet' || lecture.page === 'couverture') {   // depuis un objet ou la couverture : on reprend la lecture sur la page suivante, au zoom de base
    lecture.mode = 'page'; lecture.dir = DIR_LECT;
    lecture.dist = distPourPxu(Math.min((innerHeight - 110) / (H * 0.8), (etroit() ? (innerWidth - 40) * 1.6 : largeurLecture()) / W));
  }
  viserPage(vers < 0 ? 'couverture' : sens < 0 && pageDeTexteADroite(vers) ? 'droite' : 'gauche');
}
// Flèches du clavier : en lecture, on passe d'abord par l'autre page si elle porte du texte (entretiens), puis on tourne.
function avancer(sens) {
  if (!lecture.actif || lecture.mode === 'rangee') { aller(pos + sens); return; }
  if (tour || occupe) return;
  if (lecture.mode === 'page' && pageDeTexteADroite(pos) && lecture.page === (sens > 0 ? 'gauche' : 'droite')) { viserPage(sens > 0 ? 'droite' : 'gauche'); return; }
  aller(pos + sens, false, false, true);
}
function sortirLecture() {
  if (!lecture.actif) return;
  lecture.actif = false; canvas.style.cursor = '';
  if (lecture.mode === 'rangee' && pos >= 0 && !transition) montrerObjet(pos);
  majInterface();
}
// À la souris, la position du curseur à l'écran choisit la partie de la page regardée.
function cibleSouris(out) {
  const t = tanFov(), m = 0.06;
  const hz = lecture.dist * t * (1 - 140 / innerHeight) / lecture.dir.y;   // demi-hauteur visible, mesurée sur la page
  const hx = lecture.dist * t * camera.aspect;
  const S = surfaceLue();
  const axe = (a0, a1, demi, u) => ((a1 - a0) / 2 + m <= demi ? (a0 + a1) / 2 : lerp(a0 - m + demi, a1 + m - demi, u));
  const u = clamp((lecture.sx / innerWidth - 0.15) / 0.7, 0, 1), w = clamp((lecture.sy / innerHeight - 0.15) / 0.7, 0, 1);
  return out.set(etroit() ? axe(S.x0, S.x1, hx, u) : xLecture(), S.y, axe(-S.z, S.z, hz, w));
}
// zoom de facteur f (distance × f) autour du point q, qui reste sous le curseur
function zoomAutour(q, f, immediat) {
  const { dMin, dMax } = bornesLecture();
  if (f > 1 && lecture.dist >= dMax * 0.999) {   // au dézoom maximal, on insiste un instant pour revenir au livre
    const t = performance.now();
    if (!lecture.butee) lecture.butee = t;
    else if (!immediat && t - lecture.butee > 350) sortirLecture();
    return;
  }
  lecture.butee = 0;
  const d = clamp(lecture.dist * f, dMin, dMax), k = d / lecture.dist;
  if (lecture.mode === 'page') { lecture.cible.sub(q).multiplyScalar(k).add(q); bornerCible(lecture.cible); }
  else {   // objet : on s'approche du point visé (une carte, une étiquette) ; au dézoom, la vue se recentre
    lecture.cible.sub(q).multiplyScalar(k).add(q);
    const ecart = lecture.cible.clone().sub(lecture.centre), libre = lecture.rayon * clamp(2 * (lecture.dFit - d) / (lecture.dFit - dMin), 0, 1);
    if (ecart.length() > libre) lecture.cible.copy(lecture.centre).addScaledVector(ecart.normalize(), libre);
  }
  lecture.dist = d; dejaZoome = true; majAide();
  if (immediat) { cible.copy(lecture.cible); camPos.copy(lecture.cible).addScaledVector(lecture.dir, d); placerCamera(); }
}
// déplace la vue pour que le point `ancre` (sur la page) revienne sous l'écran (x, y)
function ramener(ancre, x, y) {
  if (lecture.mode !== 'page') return;
  const p = surPlanLecture(x, y); if (!p) return;
  const avant = lecture.cible.clone();
  bornerCible(lecture.cible.add(ancre.clone().sub(p).setY(0)));
  const d = lecture.cible.clone().sub(avant);
  cible.add(d); camPos.add(d); placerCamera();
}

// ---------------------------------------------------------------- pointeur : tourner les pages, lire, manipuler l'objet
const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
const planTable = new THREE.Plane(new THREE.Vector3(0, 1, 0), -Y_D), planLecture = new THREE.Plane(new THREE.Vector3(0, 1, 0), -Y_LECT);
const pt = new THREE.Vector3();
// Les clics sur le livre se calculent dans son propre repère (il bouge) ; la rangée et l'objet, dans celui de la scène (monde).
function rayon(x, y, cam = camPointeur) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, cam);
}
function surTable(e) { rayon(e.clientX, e.clientY); return raycaster.ray.intersectPlane(planTable, pt) ? pt.clone() : null; }
function surPlanLecture(x, y) { rayon(x, y); return raycaster.ray.intersectPlane(planLecture, pt) ? pt.clone() : null; }
// en lecture d'objet : point visé sur le plan qui passe par le centre de l'objet, face à la caméra
const planObjet = new THREE.Plane();
function surPlanObjet(x, y) {
  rayon(x, y); planObjet.setFromNormalAndCoplanarPoint(lecture.dir, lecture.centre);
  return raycaster.ray.intersectPlane(planObjet, pt) ? pt.clone() : null;
}
const viseLecture = (x, y) => lecture.mode !== 'page' ? surPlanObjet(x, y) : surPlanLecture(x, y);
// dos d'un livre de la rangée sous le pointeur (si la page du livre ouvert n'est pas devant)
function surRangee(e) {
  if (transition || LIVRES.length < 2) return null;
  rayon(e.clientX, e.clientY, camera);
  const h = raycaster.intersectObjects(LIVRES.filter(L => L.proxy.visible && !L.vol).map(L => L.proxy), true)[0];
  if (!h) return null;
  const p = raycaster.ray.intersectPlane(planTable, new THREE.Vector3());
  if (p && zone(p) && p.distanceTo(raycaster.ray.origin) < h.distance) return null;
  let o = h.object; while (o && !o.userData.livre) o = o.parent;
  return o ? o.userData.livre : null;
}
function surObjet(e) {
  if (objet.etat !== 'visible' && objet.etat !== 'entree') return false;
  rayon(e.clientX, e.clientY, camera); return raycaster.intersectObject(flot, true).length > 0;
}
// zone touchée : 'droite' (page droite ou couverture) / 'gauche' / null
function zone(p) {
  if (!p || Math.abs(p.z) > H / 2 + OV) return null;
  if (pos < 0) return p.x > 0 && p.x < W + OV ? 'droite' : null;
  if (p.x > 0.02 && p.x < W + OV) return 'droite';
  if (p.x < -0.02 && p.x > -(W + OV)) return 'gauche';
  return null;
}
const autrePage = p => lecture.mode !== 'page' || (lecture.page !== 'couverture' && (p.x < 0) !== (lecture.page === 'gauche'));
const BORD = 0.35;   // bande du bord extérieur : clic = tourner la page ; ailleurs : clic = lire
const auBord = p => p.x > W - BORD || p.x < -W + BORD;
// En lecture d'une page ou d'un objet, les côtés de l'écran tournent aussi la page (le bord du livre est souvent hors champ) : 1, -1 ou 0.
const coteEcran = x => !lecture.actif || lecture.mode === 'rangee' ? 0 : x > innerWidth * 0.86 && (pos < N - 1 || lecture.page === 'gauche') ? 1 : x < innerWidth * 0.14 && pos >= 0 ? -1 : 0;
// ... mais seulement vers l'extérieur de la page lue : de l'autre côté, il y a l'autre page du livre ouvert, qu'on va lire d'abord.
const versAutrePage = cote => lecture.page === (cote > 0 ? 'gauche' : 'droite');
const pointeurs = new Map();
const geste = { mode: null, id: null, x0: 0, y0: 0, px0: 0, theta0: 0, vx: 0, tPrec: 0, xPrec: 0, yPrec: 0, bouge: false, zone: null, p0: null, ancre: null, milieu: null, ecart: 0 };
const milieuEtEcart = () => {
  const [a, b] = [...pointeurs.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, ecart: Math.hypot(a.x - b.x, a.y - b.y) };
};

canvas.addEventListener('pointerdown', e => {
  if (panneauOuvert() || transition) return;
  pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  lecture.souris = e.pointerType === 'mouse';
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  if (lecture.actif && pointeurs.size === 2) {   // deux doigts : pincer pour zoomer
    const m = milieuEtEcart();
    Object.assign(geste, { mode: 'pincer', milieu: m, ecart: m.ecart });
    return;
  }
  if (geste.mode || (tour && !tour.coin)) return;
  Object.assign(geste, { id: e.pointerId, x0: e.clientX, y0: e.clientY, xPrec: e.clientX, yPrec: e.clientY, tPrec: e.timeStamp, vx: 0, bouge: false });
  if (!coteEcran(e.clientX) && surObjet(e)) { geste.mode = 'objet'; canvas.style.cursor = 'grabbing'; return; }
  if (lecture.actif && lecture.mode === 'rangee') {
    const L = surRangee(e);
    if (L) { geste.mode = 'rangee'; geste.livre = L; return; }
  }
  if (lecture.actif) {   // à la souris, la vue suit le curseur ; au doigt, on glisse
    geste.mode = 'vue'; geste.p0 = surTable(e);
    geste.ancre = lecture.souris ? null : surPlanLecture(e.clientX, e.clientY);
    return;
  }
  const L = surRangee(e);
  if (L) { geste.mode = 'rangee'; geste.livre = L; return; }
  const p = surTable(e), z = zone(p);
  if (!z) { geste.mode = null; return; }
  geste.mode = 'page'; geste.zone = z; geste.px0 = p.x; geste.p0 = p;
});

canvas.addEventListener('pointermove', e => {
  if (pointeurs.has(e.pointerId)) pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (e.pointerType === 'mouse') { lecture.souris = true; lecture.sx = e.clientX; lecture.sy = e.clientY; }
  if (!geste.mode) { survol(e); return; }
  if (geste.mode === 'pincer') {
    if (pointeurs.size < 2) return;
    const m = milieuEtEcart(), avant = geste.milieu;
    const a = viseLecture(avant.x, avant.y);
    if (a && m.ecart > 0) { zoomAutour(a, geste.ecart / m.ecart, true); ramener(a, m.x, m.y); }
    geste.milieu = m; geste.ecart = m.ecart;
    return;
  }
  if (e.pointerId !== geste.id) return;
  const dx = e.clientX - geste.xPrec, dt = Math.max(1, e.timeStamp - geste.tPrec);
  const dy = e.clientY - geste.yPrec;
  geste.vx = lerp(geste.vx, dx / dt, 0.5); geste.xPrec = e.clientX; geste.yPrec = e.clientY; geste.tPrec = e.timeStamp;
  if (!geste.bouge && Math.hypot(e.clientX - geste.x0, e.clientY - geste.y0) > 6) geste.bouge = true;
  if (!geste.bouge || geste.mode === 'rangee') return;
  if (geste.mode === 'objet') {
    pivot.rotation.y += dx * 0.012;
    pivot.rotation.x = clamp(pivot.rotation.x + dy * 0.008, -0.5, 0.7);
    objet.vy = dx * 0.012;
    return;
  }
  if (geste.mode === 'vue') {
    if (geste.ancre) { ramener(geste.ancre, e.clientX, e.clientY); dejaZoome = true; majAide(); }
    return;
  }
  // glisser la page
  if (!tour || tour.coin) {
    const vers = geste.zone === 'droite' ? pos + 1 : pos - 1;
    if (vers < -1 || vers > N - 1) { geste.mode = null; return; }
    const theta = tour ? tour.theta : null;
    if (tour) tour = null;
    cacherObjet();
    tour = preparerTour(pos, vers); tour.glisse = true;
    if (theta !== null) tour.theta = theta;
    geste.theta0 = tour.theta;
    [...texturesDe(vers)].forEach(texturePage);
  }
  if (!tour.glisse) return;
  const p = surTable(e); if (!p) return;
  let frac;
  if (tour.sens > 0) frac = clamp((geste.px0 - p.x) / (geste.px0 + W), 0, 1);
  else frac = clamp((p.x - geste.px0) / (W - geste.px0), 0, 1);
  tour.theta = tour.sens > 0 ? lerp(geste.theta0, Math.PI, frac) : lerp(geste.theta0, 0, frac);
  appliquerTheta(tour);
});

function relacher(e) {
  pointeurs.delete(e.pointerId);
  if (geste.mode === 'pincer') { if (pointeurs.size === 0) geste.mode = null; return; }
  if (!geste.mode || e.pointerId !== geste.id) return;
  const mode = geste.mode; geste.mode = null;
  canvas.style.cursor = '';
  if (mode === 'rangee') {   // premier clic : on cadre la rangée ; en vue de la rangée : on ouvre le livre
    if (!geste.bouge) { if (lecture.actif && lecture.mode === 'rangee') changerLivre(geste.livre.cle); else entrerLectureRangee(); }
    return;
  }
  if (!geste.bouge && mode === 'objet') { entrerLectureObjet(); return; }   // clic sur l'objet : on s'en approche
  if (mode === 'vue') {   // clic en lecture sur l'autre page (ou depuis un objet) : on va la lire
    const p = geste.p0;
    // à la souris, la main bouge souvent de quelques pixels pendant le clic : on le tolère
    const ecart = Math.hypot(e.clientX - geste.x0, e.clientY - geste.y0);
    if (lecture.souris ? ecart > 30 : geste.bouge) return;
    const cote = coteEcran(geste.x0);
    if (cote && versAutrePage(cote)) { entrerLecture({ x: cote * W / 2, z: -H / 2 }); return; }
    if (cote) { aller(pos + cote, false, false, true); return; }
    if (!zone(p)) return;
    if (autrePage(p)) entrerLecture(p);
    else if (auBord(p)) aller(pos + (p.x > 0 ? 1 : -1), false, false, true);   // bord extérieur de la page lue : on la tourne
    return;
  }
  if (mode === 'objet') return;
  if (!geste.bouge) {   // simple clic : au bord on tourne la page, ailleurs on s'approche pour lire
    if (auBord(geste.p0)) aller(geste.zone === 'droite' ? pos + 1 : pos - 1);
    else entrerLecture(geste.p0);
    return;
  }
  if (!tour || !tour.glisse) return;
  const t = tour, avance = t.sens > 0 ? t.theta / Math.PI : 1 - t.theta / Math.PI;
  const lance = t.sens > 0 ? geste.vx < -0.45 : geste.vx > 0.45;
  const complet = avance > 0.5 || (lance && avance > 0.04);
  const but = complet === (t.sens > 0) ? Math.PI : 0;
  const reste = Math.abs(but - t.theta) / Math.PI;
  t.glisse = false;
  animerTheta(t, but, 0.2 + 0.6 * reste, sortie, 0, () => finirTour(complet));
}
canvas.addEventListener('pointerup', relacher);
canvas.addEventListener('pointercancel', relacher);

// molette : vers l'avant sur une page, on s'en approche ; en lecture, zoom vers le curseur
canvas.addEventListener('wheel', e => {
  if (panneauOuvert()) return;
  e.preventDefault();
  const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
  if (!lecture.actif) {
    if (dy < 0 && !(tour && !tour.coin)) { const p = surTable(e); if (zone(p)) entrerLecture(p); }
    return;
  }
  if (performance.now() - lecture.depuis < 250 && dy > 0) return;   // inertie du pavé tactile juste après l'entrée
  const q = viseLecture(e.clientX, e.clientY) || lecture.cible.clone();
  if (q) zoomAutour(q, Math.exp(clamp(dy, -150, 150) * 0.0018), false);
}, { passive: false });
canvas.addEventListener('dblclick', () => { if (lecture.actif && !tour && !occupe && performance.now() - lecture.depuis > 500) sortirLecture(); });

// Survol : le coin de la page se soulève un peu, le curseur indique ce qui se manipule
function survol(e) {
  if (e.pointerType !== 'mouse' || panneauOuvert() || transition) return;
  if (coteEcran(e.clientX)) { const c = coteEcran(e.clientX); canvas.style.cursor = versAutrePage(c) ? 'zoom-in' : c > 0 ? 'e-resize' : 'w-resize'; return; }
  if (surObjet(e)) { canvas.style.cursor = 'grab'; leverCoin(null); survole = null; majEtiquette(null); return; }
  if (!lecture.actif || lecture.mode === 'rangee') {
    survole = surRangee(e); majEtiquette(survole, e);
    if (survole) { canvas.style.cursor = 'pointer'; leverCoin(null); return; }
  }
  if (lecture.actif) {
    const p = surTable(e), z = zone(p);
    canvas.style.cursor = !z ? '' : autrePage(p) ? 'zoom-in' : auBord(p) ? 'pointer' : '';
    return;
  }
  const p = surTable(e), z = zone(p);
  const bord = z && auBord(p);
  canvas.style.cursor = !z ? '' : bord ? 'pointer' : 'zoom-in';
  leverCoin(bord && pos >= 0 ? z : null);
}
function leverCoin(z) {
  if (occupe || (tour && !tour.coin)) return;
  if (z) {
    if (tour && tour.coin && tour.zone === z) return;
    if (tour) { tour = null; poserRepos(pos); }
    const vers = z === 'droite' ? pos + 1 : pos - 1;
    if (vers < -1 || vers > N - 1) return;
    tour = preparerTour(pos, vers); tour.coin = true; tour.zone = z;
    const leve = tour.couverture ? 0.09 : 0.13;
    animerTheta(tour, tour.sens > 0 ? leve : Math.PI - leve, 0.35, sortie);
  } else if (tour && tour.coin && !tour.retour) {
    const t = tour; t.retour = true;
    animerTheta(t, t.sens > 0 ? 0 : Math.PI, 0.3, sortie, 0, () => { if (tour === t) { tour = null; poserRepos(pos); } });
  }
}
canvas.addEventListener('pointerleave', () => { survole = null; majEtiquette(null); if (!geste.mode && !lecture.actif) leverCoin(null); });
// étiquette qui suit le curseur au survol d'un dos
function majEtiquette(L, e) {
  const el = $('etiquette');
  if (!L) { el.hidden = true; return; }
  el.innerHTML = '<strong></strong><span></span><em></em>';
  el.querySelector('strong').textContent = nbsp(L.titre);
  el.querySelector('span').textContent = nbsp(L.principal ? 'Le livre principal de l’enquête' : L.role);
  el.querySelector('em').textContent = L.principal ? 'Cliquer pour y revenir' : 'Cliquer pour ouvrir l’entretien';
  el.hidden = false;
  const r = el.getBoundingClientRect();
  el.style.left = Math.min(e.clientX + 16, innerWidth - r.width - 8) + 'px';
  el.style.top = Math.min(e.clientY + 18, innerHeight - r.height - 8) + 'px';
}

// ---------------------------------------------------------------- interface
const elFolio = $('folio'), elAide = $('aide'), elSommaire = $('sommaire'), elContact = $('contact');
const numPage = url => parseInt(url.match(/p(\d+)\.\w+$/)[1], 10);
const nbsp = s => s.replace(/ ([:;?!»])/g, ' $1').replace(/« /g, '« ');
function folioDe(p) { return p < 0 ? 'Couverture' : `Pages ${numPage(DOUBLES[p].left)}–${numPage(DOUBLES[p].right)}`; }
const panneauOuvert = () => !elSommaire.hidden || !elContact.hidden;

function majAide() {
  let txt = '';
  if (pos < 0 && !dejaOuvert && !lecture.actif) txt = TACTILE ? 'Touchez la couverture pour la voir de près · touchez son bord pour ouvrir le livre' : 'Cliquez sur la couverture pour la voir de près · cliquez ou glissez son bord pour ouvrir le livre';
  else if (lecture.actif && lecture.mode === 'rangee') txt = TACTILE ? 'Touchez un livre pour l’ouvrir' : 'Cliquez sur un livre pour l’ouvrir · Échap : revenir au livre';
  else if (lecture.actif && lecture.mode === 'objet' && !dejaZoome) txt = TACTILE ? 'Glissez l’objet pour le tourner · pincez pour zoomer' : 'Glissez l’objet pour le tourner · molette : zoomer · Échap : revenir au livre';
  else if (lecture.actif && !dejaZoome) txt = TACTILE ? 'Glissez pour vous déplacer · pincez pour zoomer · touchez l’autre page pour la lire, le bord extérieur pour tourner' : 'Molette : zoomer · cliquez sur l’autre page pour la lire, sur le bord extérieur pour tourner · Échap : revenir au livre';
  else if (pos >= 0 && !dejaLu && !lecture.actif) txt = TACTILE ? 'Touchez une page pour la lire de près · glissez son bord pour la tourner' : 'Cliquez sur une page pour la lire de près · cliquez ou glissez son bord pour la tourner';
  else if (pos >= 0 && LIVRES.length > 1 && !dejaRangee && !lecture.actif && nbTours < 4) txt = TACTILE ? 'Les livres rangés derrière contiennent les entretiens : touchez-les pour les voir de près' : 'Les livres rangés derrière contiennent les entretiens : cliquez dessus pour les voir de près';
  if (txt) elAide.textContent = nbsp(txt);
  elAide.classList.toggle('cachee', !txt);
}
function majInterface() {
  elFolio.textContent = folioDe(pos);
  $('btn-prec').disabled = pos < 0;
  $('btn-suiv').disabled = pos >= N - 1;
  // en vue rapprochée (page, objet, couverture, rangée), seules restent les commandes pour revenir au livre
  // rangée et couverture : le fond est gris moyen, où l'inversion des couleurs rendrait le texte invisible
  document.body.classList.toggle('sans-inversion', lecture.actif && (lecture.mode === 'rangee' || (lecture.mode === 'page' && lecture.page === 'couverture')));
  const cote = lecture.actif && lecture.mode !== 'rangee' && !etroit();
  document.body.classList.toggle('titre-a-cote', cote);
  document.body.classList.toggle('titre-a-droite', cote && aDroite());
  mesurerTitre();
  for (const id of ['btn-prec', 'btn-suiv']) $(id).style.visibility = lecture.actif ? 'hidden' : '';
  $('btn-vue').hidden = !lecture.actif;
  elFolio.hidden = lecture.actif;
  document.querySelectorAll('#liste-sommaire li').forEach(li => {
    const cible = +li.dataset.cible, fin = +li.dataset.fin;
    li.classList.toggle('actif', pos >= cible && pos <= fin);
  });
  majAide();
  const prefixe = livreCourant && !livreCourant.principal ? livreCourant.cle : '';
  const hash = pos < 0 ? (prefixe ? '#' + prefixe : '') : `#${prefixe ? prefixe + '-' : ''}page-${numPage(DOUBLES[pos].left)}`;
  history.replaceState(null, '', hash || location.pathname);
}

function construireSommaire() {
  const ol = $('liste-sommaire'); ol.innerHTML = '';
  const L = livreCourant, entrees = [{ titre: 'Couverture', cible: -1, fin: -1, genre: 'couverture' }];
  if (L.principal) L.doubles.forEach((d, i) => {
    if (d.first) entrees.push({ titre: d.title, num: d.num, cible: i, genre: d.kind === 'section' ? 'section' : 'partie', page: numPage(d.left) });
  });
  else {
    entrees.push({ titre: L.titre, cible: 0, genre: 'partie', page: numPage(L.doubles[0].left) });
    for (const s of L.sommaire) entrees.push({ titre: s.titre, cible: s.double, genre: 'section', page: numPage(L.doubles[s.double].left) });
  }
  $('titre-sommaire').textContent = nbsp(L.principal ? 'Sommaire' : 'Entretien · ' + L.titre);
  entrees.forEach((en, k) => {
    if (en.cible >= 0) en.fin = Math.max(en.cible, (entrees[k + 1] ? entrees[k + 1].cible : L.doubles.length) - 1);
    const li = document.createElement('li'); li.className = en.genre;
    li.dataset.cible = en.cible; li.dataset.fin = en.fin;
    const b = document.createElement('button');
    const dispo = en.cible < N;
    b.disabled = !dispo;
    const num = en.genre === 'partie' && en.num ? `<span class="num carre">${String(en.num).padStart(2, '0')}</span>` : `<span class="num">${en.num || ''}</span>`;
    b.innerHTML = num + `<span class="titre-entree"></span>` +
      `<span class="page">${dispo ? (en.page ? 'p. ' + en.page : '') : 'à venir'}</span>`;
    b.querySelector('.titre-entree').textContent = nbsp(en.titre);
    b.addEventListener('click', () => { fermerPanneaux(); aller(en.cible); });
    li.appendChild(b); ol.appendChild(li);
  });
  // les livres de la rangée
  const ul = $('liste-livres'); ul.innerHTML = '';
  $('bloc-livres').hidden = LIVRES.length < 2;
  for (const M of LIVRES) {
    const li = document.createElement('li'); li.className = 'livre' + (M === L ? ' actif' : '');
    const b = document.createElement('button');
    b.innerHTML = '<span class="pastille"></span><span class="titre-entree"></span><span class="page"></span>';
    b.querySelector('.pastille').style.background = M.toileCss;
    b.querySelector('.titre-entree').textContent = nbsp(M.titre);
    b.querySelector('.page').textContent = M === L ? 'ouvert' : nbsp(M.principal ? 'livre principal' : M.role);
    if (M === L) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => { fermerPanneaux(); changerLivre(M.cle); });
    li.appendChild(b); ul.appendChild(li);
  }
}

let focusAvant = null;
const PANNEAUX = [[elSommaire, $('btn-sommaire')], [elContact, $('btn-contact')]];
function ouvrirPanneau(el) {
  if (!panneauOuvert()) focusAvant = document.activeElement;
  for (const [p, b] of PANNEAUX) { p.hidden = p !== el; b.setAttribute('aria-expanded', String(p === el)); }
  leverCoin(null); majEtiquette(null);
  el.querySelector('[data-fermer]').focus();
}
function fermerPanneaux() {
  for (const [p, b] of PANNEAUX) { p.hidden = true; b.setAttribute('aria-expanded', 'false'); }
  if (focusAvant && focusAvant.focus) focusAvant.focus(); focusAvant = null;
}
for (const [p, b] of PANNEAUX) b.addEventListener('click', () => (p.hidden ? ouvrirPanneau(p) : fermerPanneaux()));
$('btn-vue').addEventListener('click', sortirLecture);
$('btn-principal').addEventListener('click', () => changerLivre('livre'));
$('btn-prec').addEventListener('click', () => aller(pos - 1));
$('btn-suiv').addEventListener('click', () => aller(pos + 1));
document.querySelectorAll('[data-fermer]').forEach(b => b.addEventListener('click', fermerPanneaux));
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (panneauOuvert()) fermerPanneaux(); else sortirLecture(); return; }
  if (transition || panneauOuvert() || (e.target.closest?.('button') && (e.key === ' ' || e.key === 'Enter'))) return;
  if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); avancer(1); }
  else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); avancer(-1); }
  else if (e.key === 'Home') aller(-1);
  else if (lecture.actif && ['+', '=', '-'].includes(e.key)) zoomAutour(lecture.cible.clone(), e.key === '-' ? 1.25 : 0.8, false);
});

// ---------------------------------------------------------------- préchargement autour de la page courante
function apresDeplacement() {
  if (pos >= 0) dejaOuvert = true;
  majInterface();
  montrerObjet(pos);
  const garder = new Set(), modelesGardes = new Set();
  for (let i = pos - 2; i <= pos + 2; i++) if (DOUBLES[i]) { texturesDe(i).forEach(u => garder.add(u)); modelesGardes.add(DOUBLES[i].obj); }
  for (const i of [pos, pos + 1, pos - 1, Math.max(pos, 0)]) if (DOUBLES[i]) texturesDe(i).forEach(texturePage);
  for (const i of [pos + 1, pos - 1]) if (DOUBLES[i]?.obj) modele(DOUBLES[i].obj);   // les entretiens n'ont un objet qu'à l'ouverture
  for (const [url, e] of textures) if (!garder.has(url) && e.tex) { e.tex.dispose(); textures.delete(url); }
  for (const cle of [...modeles.keys()]) if (!modelesGardes.has(cle) && cle !== objet.cle) libererModele(cle);
}

// ---------------------------------------------------------------- boucle
const horloge = new THREE.Clock(), cadreR = { cible: new THREE.Vector3(), pos: new THREE.Vector3() };
// Le livre qui s'approche sort du cône du projecteur : la lumière d'ambiance (sans effet sur le sol) prend le relais.
let proximite = 0;
const AMBIANCE = 0.85, AMBIANCE_LECTURE = 0.72;
function eclairerLecture(k) { scene.environmentIntensity = lerp(AMBIANCE, AMBIANCE_LECTURE, k); }
function boucle(now) {
  const dt = Math.min(horloge.getDelta(), 0.05), t = horloge.elapsedTime;
  if (tour && tour.anim && now >= tour.anim.t0) {
    const a = tour.anim, k = clamp((now - a.t0) / a.duree, 0, 1);
    tour.theta = lerp(a.de, a.vers, a.ease(k)); appliquerTheta(tour);
    if (k >= 1) { tour.anim = null; a.fin && a.fin(); }
  }
  if (objet.anim) {
    const a = objet.anim, k = clamp((now - a.t0) / a.duree, 0, 1);
    support.scale.setScalar(Math.max(lerp(a.de, a.vers, a.ease(k)), 0.0001));
    if (k >= 1) { objet.anim = null; a.fin && a.fin(); }
  }
  // balancement de l'objet sur la page (pilote de livre.py : 0,22·sin(frame/46) à 24 i/s) ; le flottement vient des pilotes du modèle
  flot.rotation.y = 0.22 * Math.sin(t * 24 / 46);
  if (geste.mode !== 'objet') { pivot.rotation.y += objet.vy; objet.vy *= 0.94; pivot.rotation.x *= 0.97; }
  if (objet.courant && objet.etat !== 'cache') { objet.courant.pilotes?.(t * 24); objet.courant.anim?.(t); }
  poserLivre(IDENTITE);
  garderAuDessusDeLaPage(dt);
  animerRangee(dt, now);
  // caméra : couverture fermée -> livre ouvert -> lecture de près
  const ouv = tour && tour.couverture ? tour.theta / Math.PI : (pos < 0 ? 0 : 1);
  ouvertureCam = lerp(ouvertureCam, ouv, 1 - Math.exp(-dt * 3.5));
  const vientLire = lecture.actif && lecture.mode !== 'rangee';   // page, couverture ou objet : le livre vient vers la caméra
  if (vientLire) cadrage(ouvertureCam, cadreR);
  if (lecture.actif) {
    if (lecture.mode === 'page' && lecture.souris && geste.mode !== 'pincer') cibleSouris(lecture.cible);
    else if (lecture.mode === 'page') bornerCible(lecture.cible);
    cadre.cible.copy(lecture.cible); cadre.pos.copy(lecture.cible).addScaledVector(lecture.dir, tour && !tour.coin ? Math.max(lecture.dist, RECUL_TOUR) : lecture.dist);
  }
  else cadrage(ouvertureCam, cadre);
  const k = 1 - Math.exp(-dt * (lecture.actif ? (tour && !tour.coin ? 8 : 5) : 6));
  cible.lerp(cadre.cible, k); camPos.lerp(cadre.pos, k);
  const but = vientLire ? cadreR : cadre;
  cibleR.lerp(but.cible, k); posR.lerp(but.pos, k);
  proximite = lerp(proximite, vientLire ? 1 : 0, k); eclairerLecture(proximite);
  placerCamera();
  renderer.render(scene, camera);
  requestAnimationFrame(boucle);
}

// ---------------------------------------------------------------- démarrage
async function demarrer() {
  const [livreJson, entretiens] = await Promise.all([
    fetch('assets/livre.json' + VERSION).then(r => r.json()),
    fetch('assets/entretiens.json' + VERSION).then(r => (r.ok ? r.json() : { livres: [] })).catch(() => ({ livres: [] }))]);
  LIVRE = livreJson;
  await Promise.all(['400 64px Redaction', 'italic 400 64px Redaction'].map(f => document.fonts.load(f))).catch(() => {});
  const nPrincipal = LIVRE.doubles_pages.length;
  LIVRES.push({ cle: 'livre', principal: true, titre: LIVRE.titre, toileCss: TOILE_CSS, couleur: TOILE.clone(), doubles: LIVRE.doubles_pages, k: 1.45 });
  for (const e of entretiens.livres) LIVRES.push({ ...e, principal: false, toileCss: cssCouleur(e.couleur), couleur: srgb(...e.couleur),
    doubles: e.doubles_pages, k: 0.95 + 0.5 * e.doubles_pages.length / nPrincipal });   // dos épaissis pour rester lisibles
  for (const L of LIVRES) { L.survol = 0; L.vol = null; }
  if (LIVRES.length > 1) LIVRES.forEach(construireCopie);
  // reprise à l'adresse indiquée (#page-4, #theo, #theo-page-6)
  const m = location.hash.match(/^#(?:([a-z]+)(?:-|$))?(?:page-(\d+))?$/) || [];
  installerLivre(LIVRES.find(L => L.cle === m[1] && !L.principal) || LIVRES[0]);
  if (m[2]) { const i = DOUBLES.findIndex(d => numPage(d.left) === +m[2]); if (i >= 0) pos = i; }
  ouvertureCam = pos < 0 ? 0 : 1;
  await Promise.allSettled(texturesDe(Math.max(pos, 0)).map(texturePage));
  poserRepos(pos);
  redimensionner(); cadrage(ouvertureCam, cadre); cible.copy(cadre.cible); camPos.copy(cadre.pos); cibleR.copy(cadre.cible); posR.copy(cadre.pos); mesurerTitre();
  apresDeplacement();
  requestAnimationFrame(boucle);
  $('chargement').classList.add('fini');
}
demarrer().catch(err => {
  console.error(err);
  $('chargement').textContent = 'Le livre n’a pas pu se charger. Ouvrez le site depuis un serveur web (pas en double-cliquant le fichier).';
});
