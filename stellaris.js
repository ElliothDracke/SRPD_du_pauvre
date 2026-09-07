/* Ce que la sauvegarde d'un jeu sait dire de la partie en cours — et que Steam ignore.
 *
 * ⚠️ CE FICHIER EST, PAR NATURE, LE SEUL QUI NE SE GENERALISE PAS. Tout le reste du pont marche
 * avec n'importe quel jeu parce qu'il ne lit que Steam et Discord ; ici on ouvre un format prive.
 * D'ou le registre en bas : un jeu = une fonction, ajoutee sans toucher au pont.
 *
 * Le .sav de Stellaris est un zip de deux entrees : `gamestate` (63 Mo une fois deplie — on n'y
 * touche pas) et `meta`, 852 caracteres qui portent le nom de l'empire, la date EN JEU, les DLC,
 * le portrait, le drapeau, la flotte et le nombre de planetes.
 *
 * 🎨 LE DRAPEAU SE RECONSTITUE, il n'existe nulle part en image. Mesure, pas supposition :
 *   · les DDS sont NON COMPRESSES (fourcc vide, 32 bits, masques ARGB) — aucun DXT a decoder ;
 *   · le fond est un MASQUE COMPLEMENTAIRE a deux couleurs : sur les 40 000 pixels de flag_BG_36,
 *     zero ne s'ecarte de R+G = 254. Le canal R porte la couleur 1, le G la couleur 2, le B est
 *     vide (moyenne 2,7) et l'alpha vaut 255 partout ;
 *   · l'icone, elle, est un dessin quasi blanc (1,1 % de gris purs, exemples autour de 210) avec
 *     un vrai canal alpha : on la multiplie par la troisieme couleur.
 * Le PNG est ecrit a la main — zlib suffit, il n'y a que trois blocs et un CRC.
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

// ── un zip lu par son catalogue, pas en devinant ─────────────────────────────
function entreeZip(fichier, nom) {
  const fd = fs.openSync(fichier, "r");
  try {
    const taille = fs.fstatSync(fd).size;
    // la fin du catalogue est a la fin du fichier, precedee d'un commentaire de longueur variable
    const queue = Buffer.alloc(Math.min(66000, taille));
    fs.readSync(fd, queue, 0, queue.length, taille - queue.length);
    let fin = -1;
    for (let i = queue.length - 22; i >= 0; i--) if (queue.readUInt32LE(i) === 0x06054b50) { fin = i; break; }
    if (fin < 0) throw new Error("catalogue introuvable");
    const nb = queue.readUInt16LE(fin + 10), debut = queue.readUInt32LE(fin + 16);
    const cat = Buffer.alloc(queue.readUInt32LE(fin + 12));
    fs.readSync(fd, cat, 0, cat.length, debut);
    let p = 0;
    for (let i = 0; i < nb; i++) {
      if (cat.readUInt32LE(p) !== 0x02014b50) throw new Error("catalogue abime");
      const lnom = cat.readUInt16LE(p + 28), lextra = cat.readUInt16LE(p + 30), lcom = cat.readUInt16LE(p + 32);
      if (cat.toString("utf8", p + 46, p + 46 + lnom) === nom) {
        const methode = cat.readUInt16LE(p + 10), taillec = cat.readUInt32LE(p + 20), pos = cat.readUInt32LE(p + 42);
        const tete = Buffer.alloc(30);
        fs.readSync(fd, tete, 0, 30, pos);
        const donnees = Buffer.alloc(taillec);
        fs.readSync(fd, donnees, 0, taillec, pos + 30 + tete.readUInt16LE(26) + tete.readUInt16LE(28));
        return methode === 0 ? donnees : zlib.inflateRawSync(donnees);
      }
      p += 46 + lnom + lextra + lcom;
    }
    throw new Error("entree « " + nom + " » absente");
  } finally { fs.closeSync(fd); }
}

// ── le PNG, ecrit a la main : trois blocs, un CRC, zlib pour le reste ────────
const TABLE_CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
const crc32 = b => { let c = -1; for (let i = 0; i < b.length; i++) c = TABLE_CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function bloc(type, donnees) {
  const t = Buffer.concat([Buffer.from(type, "ascii"), donnees]);
  const l = Buffer.alloc(4); l.writeUInt32BE(donnees.length, 0);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(t), 0);
  return Buffer.concat([l, t, c]);
}
function png(w, h, rgba) {
  const ligne = w * 4 + 1, brut = Buffer.alloc(ligne * h);   // un octet de filtre (0) par ligne
  for (let y = 0; y < h; y++) rgba.copy(brut, y * ligne + 1, y * w * 4, (y + 1) * w * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;   // 8 bits par canal, RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    bloc("IHDR", ihdr), bloc("IDAT", zlib.deflateSync(brut, { level: 9 })), bloc("IEND", Buffer.alloc(0))]);
}

/* DXT5 : 16 octets par bloc de 4x4 pixels — 8 pour l'alpha (deux bornes puis des indices sur
   3 bits), 8 pour la couleur (deux bornes RGB565 puis des indices sur 2 bits). Une seule passe,
   pas de dependance : le decodage complet d'un fond 400x400 tient dans la milliseconde. */
function dxt5(d, w, h) {
  const px = Buffer.alloc(w * h * 4);
  let p = 0;
  for (let by = 0; by < h; by += 4)
    for (let bx = 0; bx < w; bx += 4, p += 16) {
      const a0 = d[p], a1 = d[p + 1], A = [a0, a1];
      if (a0 > a1) for (let i = 1; i < 7; i++) A.push(((7 - i) * a0 + i * a1) / 7 | 0);
      else { for (let i = 1; i < 5; i++) A.push(((5 - i) * a0 + i * a1) / 5 | 0); A.push(0, 255); }
      let ab = 0n;
      for (let i = 0; i < 6; i++) ab |= BigInt(d[p + 2 + i]) << BigInt(8 * i);
      // RGB565 : bleu sur les bits bas, rouge sur les hauts — on sort deja en BGR
      const seize = c => [(c & 31) * 255 / 31 | 0, ((c >> 5) & 63) * 255 / 63 | 0, ((c >> 11) & 31) * 255 / 31 | 0];
      const C = [seize(d.readUInt16LE(p + 8)), seize(d.readUInt16LE(p + 10))];
      C.push(C[0].map((v, k) => (2 * v + C[1][k]) / 3 | 0));
      C.push(C[0].map((v, k) => (v + 2 * C[1][k]) / 3 | 0));
      const cb = d.readUInt32LE(p + 12);
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          const X = bx + x, Y = by + y;
          if (X >= w || Y >= h) continue;
          const i = y * 4 + x, o = (Y * w + X) * 4, col = C[(cb >>> (2 * i)) & 3];
          px[o] = col[0]; px[o + 1] = col[1]; px[o + 2] = col[2];
          px[o + 3] = A[Number((ab >> BigInt(3 * i)) & 7n)];
        }
    }
  return px;
}

/* ── DDS : 128 octets d'en-tete, puis les pixels en BGRA ─────────────────────
   ⚠️ TROIS FORMATS COHABITENT, releve sur les 1032 fichiers de drapeaux du jeu : 968 en 32 bits
   BGRA, 52 en DXT5 compresse, 12 en 24 bits sans canal alpha. N'en lire qu'un faisait echouer 6 %
   des drapeaux sur « DDS tronque » — dont pattern_01, un fond tres courant. */
function dds(fichier) {
  const b = fs.readFileSync(fichier);
  if (b.toString("ascii", 0, 4) !== "DDS ") throw new Error("pas un DDS");
  const h = b.readUInt32LE(12), w = b.readUInt32LE(16);
  const fourcc = b.toString("ascii", 84, 88), d = b.subarray(128);
  if (fourcc === "DXT5") return { w, h, px: dxt5(d, w, h) };
  if (fourcc.charCodeAt(0)) throw new Error("DDS comprime en " + fourcc.replace(/\0/g, ""));
  if (d.length >= w * h * 4) return { w, h, px: d };
  if (d.length >= w * h * 3) {   // 24 bits : le canal alpha n'existe pas, on le pose opaque
    const px = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      px[i * 4] = d[i * 3]; px[i * 4 + 1] = d[i * 3 + 1];
      px[i * 4 + 2] = d[i * 3 + 2]; px[i * 4 + 3] = 255;
    }
    return { w, h, px };
  }
  throw new Error("DDS tronque");
}

/* 🎨 TEINTER OU NON : C'EST L'ICONE QUI DECIDE, PAS NOUS. Certaines sont des FORMES en niveaux de
   gris, faites pour prendre la troisieme couleur ; d'autres sont des dessins deja peints. Mesure
   sur lithoid_12 : 1,1 % de pixels gris seulement, teintes dominantes beiges (208,176,144). La
   multiplier par « black » la rendait noire — alors que le jeu l'affiche beige. On regarde donc
   ce qu'elle contient avant d'y toucher, au lieu d'appliquer une regle a l'aveugle. */
const estMasque = im => {
  let gris = 0, opaques = 0;
  for (let i = 0; i < im.w * im.h; i++) {
    if (im.px[i * 4 + 3] < 200) continue;
    opaques++;
    const b = im.px[i * 4], g = im.px[i * 4 + 1], r = im.px[i * 4 + 2];
    if (Math.abs(r - g) < 12 && Math.abs(g - b) < 12) gris++;
  }
  return opaques > 0 && gris / opaques > 0.9;
};

// part de la largeur du drapeau occupee par l'icone centrale — regle sur l'affichage du jeu
const PART_ICONE = 0.62;

/* LE MONTAGE. Fond = couleur1 x (R/255) + couleur2 x (G/255) ; icone posee au centre et fondue par
   son alpha. C'est exactement ce que les mesures ont montre, et rien de plus : aucun reglage
   invente pour « faire joli ». */
function composer(fond, icone, c) {
  const w = fond.w, h = fond.h, out = Buffer.alloc(w * h * 4);
  const [c1, c2, c3] = c;
  for (let i = 0; i < w * h; i++) {
    const r = fond.px[i * 4 + 2] / 255, g = fond.px[i * 4 + 1] / 255;
    out[i * 4] = Math.min(255, c1[0] * r + c2[0] * g);
    out[i * 4 + 1] = Math.min(255, c1[1] * r + c2[1] * g);
    out[i * 4 + 2] = Math.min(255, c1[2] * r + c2[2] * g);
    out[i * 4 + 3] = 255;
  }
  if (!icone) return { w, h, px: out };
  const teinter = estMasque(icone);   // juge sur l'ORIGINALE, avant tout reechantillonnage
  /* 📏 L'ICONE SE MET A L'ECHELLE DU FOND, elle ne se pose plus a sa taille native. Les fichiers
     d'icones font tous 128 px, mais les fonds font 200 OU 400 selon le motif : la meme icone
     couvrait donc 64 % d'un drapeau et 32 % de l'autre, au hasard du fond tire. Une fraction fixe
     rend les drapeaux comparables entre eux — et rattrape le fait qu'elle etait trop petite. */
  const ic = icone.w === Math.round(w * PART_ICONE) ? icone
    : redim(icone, Math.round(w * PART_ICONE), Math.round(icone.h * w * PART_ICONE / icone.w));
  const dx = (w - ic.w) >> 1, dy = (h - ic.h) >> 1;
  for (let y = 0; y < ic.h; y++) {
    const oy = y + dy; if (oy < 0 || oy >= h) continue;
    for (let x = 0; x < ic.w; x++) {
      const ox = x + dx; if (ox < 0 || ox >= w) continue;
      const s = (y * ic.w + x) * 4, a = ic.px[s + 3] / 255;
      if (!a) continue;
      const d = (oy * w + ox) * 4;
      for (let k = 0; k < 3; k++) {
        const v = ic.px[s + (2 - k)];                         // BGRA -> RGB
        out[d + k] = out[d + k] * (1 - a) + (teinter ? v * c3[k] / 255 : v) * a;
      }
    }
  }
  return { w, h, px: out, teintee: teinter };
}

// agrandissement bilineaire : moyenner ne sert a rien quand on monte, ca ne ferait que du carre
function agrandir(im, w, h) {
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5) * im.h / h - 0.5, y0 = Math.max(0, Math.floor(fy));
    const y1 = Math.min(im.h - 1, y0 + 1), ty = Math.min(1, Math.max(0, fy - y0));
    for (let x = 0; x < w; x++) {
      const fx = (x + 0.5) * im.w / w - 0.5, x0 = Math.max(0, Math.floor(fx));
      const x1 = Math.min(im.w - 1, x0 + 1), tx = Math.min(1, Math.max(0, fx - x0));
      const o = (y * w + x) * 4;
      for (let k = 0; k < 4; k++) {
        const p00 = im.px[(y0 * im.w + x0) * 4 + k], p01 = im.px[(y0 * im.w + x1) * 4 + k];
        const p10 = im.px[(y1 * im.w + x0) * 4 + k], p11 = im.px[(y1 * im.w + x1) * 4 + k];
        out[o + k] = (p00 + (p01 - p00) * tx) * (1 - ty) + (p10 + (p11 - p10) * tx) * ty;
      }
    }
  }
  return { w, h, px: out };
}

// reduction en moyennant les pixels d'origine : pas de crenelage sur les bords obliques de l'hexagone
function redim(im, w, h) {
  if (w > im.w) return agrandir(im, w, h);
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = (x * im.w / w) | 0, x1 = Math.max(x0 + 1, ((x + 1) * im.w / w) | 0);
      const y0 = (y * im.h / h) | 0, y1 = Math.max(y0 + 1, ((y + 1) * im.h / h) | 0);
      let b = 0, g = 0, r = 0, a = 0, n = 0;
      for (let sy = y0; sy < y1 && sy < im.h; sy++)
        for (let sx = x0; sx < x1 && sx < im.w; sx++) {
          const s = (sy * im.w + sx) * 4;
          b += im.px[s]; g += im.px[s + 1]; r += im.px[s + 2]; a += im.px[s + 3]; n++;
        }
      const o = (y * w + x) * 4;
      out[o] = b / n; out[o + 1] = g / n; out[o + 2] = r / n; out[o + 3] = a / n;
    }
  return { w, h, px: out };
}

/* 🔷 LA FORME DU JEU. A l'ecran un drapeau n'est pas un carre : il est hexagonal et cercle d'un
   cadre. Les deux existent en fichiers, inutile de les redessiner — `empire_flag_200_mask.dds`
   porte la decoupe dans son ALPHA (verifie : sa couleur est noire a 100 %), `empire_flag_200_frame`
   porte le cadre. Tous deux en 212x212, donc on ramene le montage a cette taille : le cadre reste
   net, et la sortie cesse de dependre du fond, qui fait 200 ou 400 selon le motif.
   Si les deux fichiers manquent (version differente, jeu ampute), on rend le carre : pas de forme,
   mais un drapeau quand meme. */
function encadrer(im, racineJeu) {
  const d = path.join(racineJeu, "gfx", "interface", "flags");
  let masque, cadre;
  try {
    masque = dds(path.join(d, "empire_flag_200_mask.dds"));
    cadre = dds(path.join(d, "empire_flag_200_frame.dds"));
  } catch (e) { return im; }
  if (masque.w !== cadre.w || masque.h !== cadre.h) return im;
  const p = redim(im, masque.w, masque.h);
  /* ⚠️ DEUX CONVENTIONS SE CROISENT ICI. `composer` rend du RGBA — c'est ce que `png` attend — mais
     un DDS sort en BGRA. Melanger le cadre tel quel echangeait son rouge et son bleu. Le masque,
     lui, ne sert que par son alpha : son ordre de canaux n'a aucune importance.
     🧼 ET LE CADRE PORTE UN VERNIS. Releve sur le fichier : 39 % de pixels transparents (le dehors),
     6 % pleinement opaques (le lisere), et 48 % a un alpha de EXACTEMENT 64 — un gris uniforme
     rgb(109,109,110) etale sur tout l'interieur. Compose tel quel, il pose un voile gris a 25 % sur
     le drapeau et ternit les couleurs, alors que le jeu les montre franches. On retranche donc ce
     plancher et on renormalise : le voile disparait, et le degrade du lisere reste lisse — le
     couper au seuil aurait cranele son bord. */
  const VERNIS = 64;
  for (let i = 0; i < p.w * p.h; i++) {
    p.px[i * 4 + 3] = masque.px[i * 4 + 3];        // la decoupe
    const a = Math.max(0, (cadre.px[i * 4 + 3] - VERNIS) / (255 - VERNIS));
    if (!a) continue;
    for (let k = 0; k < 3; k++)
      p.px[i * 4 + k] = p.px[i * 4 + k] * (1 - a) + cadre.px[i * 4 + (2 - k)] * a;
    const opaque = Math.round(a * 255);
    if (opaque > p.px[i * 4 + 3]) p.px[i * 4 + 3] = opaque;
  }
  return p;
}

// ── les couleurs nommees : « flag = rgb { R G B } », le reste ne nous regarde pas ──
function couleurs(racine) {
  const t = fs.readFileSync(path.join(racine, "flags", "colors.txt"), "utf8");
  const m = {};
  for (const l of t.split("\n")) {
    const c = l.match(/^\s*(\w+)\s*=\s*\{\s*flag\s*=\s*rgb\s*\{\s*(\d+)\s+(\d+)\s+(\d+)\s*\}/);
    if (c) m[c[1]] = [+c[2], +c[3], +c[4]];
  }
  return m;
}

// ── le meta, format Paradox : on ne prend que ce qu'on affiche ───────────────
function lireMeta(t) {
  const un = re => (t.match(re) || [])[1] || null;
  const accolades = nom => {
    const i = t.indexOf(nom + "=");
    if (i < 0) return null;
    const j = t.indexOf("{", i), f = t.indexOf("}", j);
    return j < 0 || f < 0 ? null : t.slice(j + 1, f);
  };
  const drapeau = () => {
    const i = t.indexOf("flag=");
    if (i < 0) return null;
    const s = t.slice(i);
    const part = nom => {
      const j = s.indexOf(nom + "=");
      if (j < 0) return null;
      const bout = s.slice(j, j + 200);
      return { categorie: (bout.match(/category="([^"]*)"/) || [])[1], fichier: (bout.match(/file="([^"]*)"/) || [])[1] };
    };
    const c = accolades("colors");
    return { icone: part("icon"), fond: part("background"),
      couleurs: c ? [...c.matchAll(/"([^"]*)"/g)].map(m => m[1]) : [] };
  };
  const dlc = accolades("required_dlcs");
  return {
    nom: un(/name="([^"]*)"/),
    date: un(/date="([^"]*)"/),
    version: un(/version="([^"]*)"/),
    portrait: un(/player_portrait="([^"]*)"/),
    dlcs: dlc ? [...dlc.matchAll(/"([^"]*)"/g)].map(m => m[1]) : [],
    flottes: +un(/meta_fleets=(\d+)/) || null,
    planetes: +un(/meta_planets=(\d+)/) || null,
    flag: drapeau(),
  };
}

/* 🧬 L'ESPECE SE LIT DANS LA CLE DU PORTRAIT. Releve sur l'install : chaque fichier
   gfx/portraits/portraits/NN_portraits_<classe>.txt ne definit que des cles d'un seul prefixe —
   « pla11 » vient de 08_portraits_plantoid, « nec2 » de 15_portraits_necroid. On coupe donc au
   premier chiffre. Une cle inconnue (mod, DLC neuf) ne dit RIEN plutot que de mentir. */
// 🇬🇧 en anglais : c'est la langue du jeu, et la carte Discord est lue par ses amis
const ESPECES = {
  hum: "Human", human: "Human", humanoid: "Humanoid", mam: "Mammalian", mammalian: "Mammalian",
  rep: "Reptilian", avi: "Avian", art: "Arthropoid", fun: "Fungoid", mol: "Molluscoid",
  pla: "Plantoid", lith: "Lithoid", nec: "Necroid", aqu: "Aquatic", tox: "Toxoid",
  cyb: "Cybernetic", synth: "Synthetic", synth_machine: "Machine", robot: "Robot",
  machine: "Machine", psionic: "Psionic", inf: "Infernal",
  bio: "Biogenetic", ant: "Biogenetic", pro: "Biogenetic",
  swarm: "Prethoryn Swarm", exd: "Extradimensional", ai_crisis: "AI", shroud: "Shroud",
};
const especeDe = cle => {
  if (!cle) return null;
  const base = String(cle).replace(/_?\d.*$/, "");
  return ESPECES[base] || ESPECES[base.split("_")[0]] || null;
};

/* 🖼️ DE LA CLE DE SAUVEGARDE AU FICHIER D'IMAGE ────────────────────────────────
   Le portrait n'existe pas en image dans le jeu — c'est un modele 3D. Les seules images plates
   viennent d'ailleurs, et leurs noms ne suivent PAS les cles du jeu :
       aqu1  -> Aquatic_01        nec2 -> Necroids_02      tox1 -> Toxic_01
       mam6  -> Mammalian_normal_06                        cyb1 -> Cyber_01_stage_1
   Aucune regle de nommage ne relie les deux directement. Le pont passe donc par ce que le JEU
   declare : chaque cle porte (ou herite via `default`) une ENTITE, et c'est elle qui nomme la
   classe et le numero. On ne devine ensuite aucun nom de fichier : on cherche dans ceux qui sont
   reellement presents. Un portrait absent ne dit rien, il ne ment pas. */

// decoupe un texte en blocs `cle = { … }`, en COMPTANT les accolades — une expression reguliere
// s'arrete a la premiere fermante et rate tout ce qui est imbrique
function blocs(txt, prof, acc) {
  const re = /(^|\n)[ \t]*([A-Za-z_][A-Za-z_0-9]*)[ \t]*=[ \t]*\{/g;
  let m;
  while ((m = re.exec(txt))) {
    let i = re.lastIndex, p = 1;
    while (i < txt.length && p > 0) {
      const c = txt[i];
      if (c === "#") { while (i < txt.length && txt[i] !== "\n") i++; continue; }
      if (c === "{") p++; else if (c === "}") p--;
      i++;
    }
    const corps = txt.slice(re.lastIndex, i - 1);
    if (acc[m[2]] === undefined) acc[m[2]] = corps;
    if (prof < 3) blocs(corps, prof + 1, acc);   // les cles vivent DANS un bloc englobant
    re.lastIndex = i;
  }
  return acc;
}

let _defs = null;
function definitions(racineJeu) {
  if (_defs) return _defs;
  const d = path.join(racineJeu, "gfx", "portraits", "portraits");
  const acc = {};
  try {
    for (const f of fs.readdirSync(d))
      if (f.endsWith(".txt")) blocs(fs.readFileSync(path.join(d, f), "utf8"), 0, acc);
  } catch (e) { return null; }
  return (_defs = acc);
}

// l'entite d'une cle : declaree, ou heritee par `default` (les portraits genres delegent)
function entiteDe(defs, cle, vus = new Set()) {
  if (!defs[cle] || vus.has(cle)) return null;
  vus.add(cle);
  const e = defs[cle].match(/entity\s*=\s*"([^"]+)"/);
  if (e) return e[1];
  const d = defs[cle].match(/default\s*=\s*([A-Za-z_0-9]+)/);
  return d ? entiteDe(defs, d[1], vus) : null;
}

// le jeu ecrit une classe, les images en portent une autre
const ALIAS_CLASSE = { necroid: "necroids", toxoid: "toxic", cybernetics: "cyber", synthetics: "synth" };
function classeEtNum(ent) {
  const s = ent.replace(/_entity$/, "").replace(/^portrait_/, "");
  const nums = [...s.matchAll(/_(\d+)/g)].map(m => +m[1]);
  if (!nums.length) return null;
  const classe = s.split("_")[0].toLowerCase();
  // deux formes cohabitent : `classe_NN` et `classe_01_portrait_NN` — la premiere numerote le portrait
  const num = /_\d+_portrait_/.test(s) ? nums[0] : nums[nums.length - 1];
  return { classe: ALIAS_CLASSE[classe] || classe, num };
}

/* ⚠️ LE MOT DU MILIEU N'A PAS TOUJOURS LE MEME SENS. « Mammalian_normal_06 », « _massive_11 » et
   « _slender_01 » sont trois tailles d'UNE MEME numerotation, sans recouvrement — 01 a 05, 06 a 10,
   11 a 17. Mais « Mammalian_ar_06 » appartient a une SERIE distincte, qui recommence a 01. Les
   confondre renvoyait un mauvais visage sans le moindre signe d'erreur. */
const TAILLES = new Set(["normal", "massive", "slender"]);
let _index = { dossier: null, quand: 0, table: null };
function indexPortraits(dossier) {
  let quand = 0;
  try { quand = fs.statSync(dossier).mtimeMs; } catch (e) { return null; }
  if (_index.dossier === dossier && _index.quand === quand) return _index.table;
  const table = new Map();
  for (const f of fs.readdirSync(dossier)) {
    if (!f.endsWith(".png")) continue;
    const m = f.slice(0, -4).match(/^([A-Za-z]+)((?:_[a-z]+)*?)_(\d+)/);
    if (!m) continue;
    const milieu = m[2].replace(/^_/, "");
    const classe = (milieu && !TAILLES.has(milieu) ? m[1] + "_" + milieu : m[1]).toLowerCase();
    const cle = classe + "|" + (+m[3]);
    if (!table.has(cle)) table.set(cle, f);
  }
  _index = { dossier, quand, table };
  return table;
}

function fichierPortrait(racineJeu, cle, dossier) {
  const defs = definitions(racineJeu);
  if (!defs) return null;
  const ent = entiteDe(defs, cle);
  if (!ent) return null;
  const cn = classeEtNum(ent);
  if (!cn) return null;
  const table = indexPortraits(dossier);
  const nom = table && table.get(cn.classe + "|" + cn.num);
  return nom ? path.join(dossier, nom) : null;
}

// les .sav d'un dossier, du plus recent au plus ancien
function sauvegardes(dir) {
  let noms = [];
  try { noms = fs.readdirSync(dir); } catch (e) { return []; }
  return noms.filter(f => f.endsWith(".sav"))
    .map(f => { const p = path.join(dir, f); return { chemin: p, quand: fs.statSync(p).mtimeMs }; })
    .sort((a, b) => b.quand - a.quand);
}

/* 📛 LA BONNE PARTIE, PAS LA PLUS RECENTE. Le dossier porte le nom de l'empire aplati
   (« galacticlozavatanautocracy_-2005252262 ») et Steam annonce deja cet empire dans sa ligne
   (« Playing Magonan Hive (Gestalt Consciousness) in 2200 ») : on rapproche les deux. Sans cet
   indice on retombe sur « le fichier le plus recent », l'ancien comportement — qui affichait la
   partie de la veille tant que la partie du jour n'avait pas encore autosauvegarde. */
const aplatir = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
function dossierPartie(dossier, indice) {
  const dirs = fs.readdirSync(dossier, { withFileTypes: true }).filter(d => d.isDirectory());
  const plat = aplatir(indice);
  if (plat) {
    const vu = dirs.find(d => {
      const n = aplatir(d.name.replace(/_-?\d+$/, ""));
      return n.length >= 4 && plat.includes(n);
    });
    /* Steam nomme un empire : c'est CELUI-LA ou rien. Une partie neuve n'a pas encore de dossier —
       ne rien dire vaut mieux que sortir le drapeau de la partie d'hier. */
    return vu ? path.join(dossier, vu.name) : null;
  }
  let meilleur = null;
  for (const d of dirs) {
    const l = sauvegardes(path.join(dossier, d.name));
    if (l.length && (!meilleur || l[0].quand > meilleur.quand))
      meilleur = { quand: l[0].quand, dir: path.join(dossier, d.name) };
  }
  return meilleur ? meilleur.dir : null;
}

/* ⚠️ DEPUIS PEGASUS 4.4, LE META D'UN AUTOSAVE EST VIDE. Mesure sur deux versions de la meme
   installation : en Phoenix 4.0.21 l'autosave portait drapeau, portrait et compteurs ; en
   Pegasus 4.4.6 il rend file="", portrait="", meta_planets=0, meta_fleets=0. La DATE, elle, reste
   juste. On prend donc la date du plus recent, et le reste de la derniere sauvegarde qui le porte
   encore — du MEME empire, sinon on melangerait deux parties. Si aucune ne l'a : on ne montre rien. */
const metaComplet = m => !!(m && m.flag && m.flag.fond && m.flag.fond.fichier);

/* 🗃️ DEUX MEMOIRES EN PLUS DU CACHE PRINCIPAL, parce que celui-ci est indexe sur LE FICHIER LE PLUS
   RECENT — et qu'un autosave arrive a chaque mois de jeu. Sans elles, chaque autosave redepliait
   onze zips et recomposait un drapeau qui n'avait pas bouge d'un pixel.
   · le drapeau ne depend que de sa DEFINITION (fond, icone, couleurs) : elle ne change jamais
     dans une partie, donc on garde le PNG tant que cette definition est identique ;
   · le meta complet vient d'une sauvegarde ANCIENNE, qui par definition ne bougera plus : on
     retient laquelle c'etait au lieu de la rechercher. */
let _memoDrapeau = { cle: null, png: null, teintes: null, erreur: null };
let _memoPlein = { chemin: null, quand: 0, meta: null };
let _cache = { chemin: null, quand: 0, info: null, png: null };
function lireStellaris(racineJeu, docs, indice) {
  // 📂 plusieurs Documents possibles (profil, OneDrive) : c'est celui qui CONTIENT le jeu qui gagne
  const dossier = docs.map(d => path.join(d, "Paradox Interactive", "Stellaris", "save games"))
    .find(d => fs.existsSync(d));
  if (!dossier) return null;
  const dir = dossierPartie(dossier, indice);
  if (!dir) return null;
  const liste = sauvegardes(dir);
  if (!liste.length) return null;
  const s = liste[0];
  // 🗄️ une sauvegarde ne change qu'a l'autosave : inutile de deplier un zip toutes les dix secondes
  if (_cache.chemin === s.chemin && _cache.quand === s.quand) return _cache;
  const m = lireMeta(entreeZip(s.chemin, "meta").toString("utf8"));
  let plein = m, repli = null;
  if (!metaComplet(m)) {
    const vu = _memoPlein.meta && _memoPlein.meta.nom === m.nom
      && liste.find(v => v.chemin === _memoPlein.chemin && v.quand === _memoPlein.quand);
    if (vu) { plein = _memoPlein.meta; repli = path.basename(vu.chemin); }
    else for (const v of liste.slice(1, 12)) {   // 11 metas de 800 octets au pire, pas de quoi peser
      try {
        const autre = lireMeta(entreeZip(v.chemin, "meta").toString("utf8"));
        if (metaComplet(autre) && autre.nom === m.nom) {
          plein = autre; repli = path.basename(v.chemin);
          _memoPlein = { chemin: v.chemin, quand: v.quand, meta: autre };
          break;
        }
      } catch (e) {}
    }
  }
  const info = { jeu: "Stellaris", nom: m.nom, date: m.date, version: m.version,
    dlcs: m.dlcs.length, flottes: plein.flottes, planetes: plein.planetes, portrait: plein.portrait,
    espece: especeDe(plein.portrait), repli,
    fichier: path.basename(s.chemin), quand: s.quand, drapeau: false };
  let image = null;
  const cleDrapeau = plein.flag ? JSON.stringify(plein.flag) : null;
  if (cleDrapeau && cleDrapeau === _memoDrapeau.cle) {
    image = _memoDrapeau.png;                    // meme definition = meme image, on ne recalcule rien
    if (image) { info.drapeau = true; info.teintes = _memoDrapeau.teintes; }
    else if (_memoDrapeau.erreur) info.erreurDrapeau = _memoDrapeau.erreur;
  } else {
    try {
      const noms = couleurs(racineJeu);
      const c = (plein.flag.couleurs || []).map(n => noms[n] || [128, 128, 128]);
      while (c.length < 3) c.push([128, 128, 128]);
      const fond = dds(path.join(racineJeu, "flags", plein.flag.fond.categorie, plein.flag.fond.fichier));
      let icone = null;
      try { icone = dds(path.join(racineJeu, "flags", plein.flag.icone.categorie, plein.flag.icone.fichier)); } catch (e) {}
      const im = encadrer(composer(fond, icone, c), racineJeu);
      image = png(im.w, im.h, im.px);
      info.drapeau = true;
      info.teintes = (plein.flag.couleurs || []).slice(0, 3);
    } catch (e) { info.erreurDrapeau = e.message; }
    // ⚠️ meme regle que pour le dossier du jeu : on ne retient QUE les succes. Memoriser un echec
    //    sur une definition qui ne changera pas de la partie, c'est le rendre definitif.
    if (image) _memoDrapeau = { cle: cleDrapeau, png: image, teintes: info.teintes || null };
  }
  _cache = { chemin: s.chemin, quand: s.quand, info, png: image };
  return _cache;
}

/* 📇 UN JEU = UNE FONCTION. Le pont ne connait que ce registre : ajouter Crusader Kings ou Rimworld
   ne demande de toucher a rien d'autre. Ce qui NE se generalise pas, c'est le contenu de la
   fonction — chaque editeur invente son format. Ce qui se generalise, c'est tout le reste du pont. */
const LECTEURS = { "281990": lireStellaris };
// meme principe pour l'image du portrait : chaque jeu nomme ses fichiers comme il l'entend
const PORTRAITS = { "281990": fichierPortrait };
module.exports = {
  connait: appid => !!LECTEURS[appid],
  // `indice` : ce que Steam annonce, qui nomme l'empire — sert a choisir la bonne partie
  lire: (appid, racineJeu, docs, indice) => {
    const f = LECTEURS[appid];
    if (!f) return null;
    try { return f(racineJeu, docs, indice); } catch (e) { return { info: { erreur: e.message }, png: null }; }
  },
  /* le chemin de l'image du portrait, ou null. `dossier` est fourni par le pont : c'est lui qui
     sait ou l'utilisateur a depose son lot d'images, ce module ne connait que le jeu. */
  portrait: (appid, racineJeu, cle, dossier) => {
    const f = PORTRAITS[appid];
    if (!f || !racineJeu || !cle || !dossier) return null;
    try { return f(racineJeu, cle, dossier); } catch (e) { return null; }
  },
};
