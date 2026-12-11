// Client du serveur de synchronisation (Supabase), sans bibliothèque : simples appels web.
// Le serveur n'a qu'un rôle : relayer les documents entre la tablette et le téléphone.
// Table unique "docs" : chemin (texte), data (json), maj (heure de l'appareil), recu (heure du serveur).

let reglages = null; // { url, cle } lus dans config/serveur.json
const CLE_SESSION = "board:session";

export async function chargerReglages() {
  try {
    const r = await fetch("config/serveur.json", { cache: "no-store" });
    const j = await r.json();
    reglages = j.url && j.cle ? { url: j.url.replace(/\/$/, ""), cle: j.cle } : null;
  } catch { reglages = null; }
  return !!reglages;
}
export const serveurConfigure = () => !!reglages;

function lireSession() { try { return JSON.parse(localStorage.getItem(CLE_SESSION)); } catch { return null; } }
function ecrireSession(s) { try { s ? localStorage.setItem(CLE_SESSION, JSON.stringify(s)) : localStorage.removeItem(CLE_SESSION); } catch { /* rien */ } }
export const estConnecte = () => !!lireSession();
export const emailConnecte = () => (lireSession() || {}).email || "";

async function appelAuth(params, corps) {
  const r = await fetch(`${reglages.url}/auth/v1/token?grant_type=${params}`, {
    method: "POST", headers: { apikey: reglages.cle, "Content-Type": "application/json" }, body: JSON.stringify(corps),
  });
  if (!r.ok) throw new Error(r.status === 400 ? "identifiants" : "reseau");
  const j = await r.json();
  return { jeton: j.access_token, renouv: j.refresh_token, expire: Date.now() + (j.expires_in - 60) * 1000, email: j.user && j.user.email };
}

export async function seConnecter(email, motDePasse) {
  if (!reglages) throw new Error("pas de serveur");
  ecrireSession(await appelAuth("password", { email, password: motDePasse }));
}
export function seDeconnecter() { ecrireSession(null); }

// Jeton valide, renouvelé si besoin. null si pas connecté.
async function jeton() {
  const s = lireSession();
  if (!s || !reglages) return null;
  if (Date.now() < s.expire) return s.jeton;
  try {
    const n = await appelAuth("refresh_token", { refresh_token: s.renouv });
    ecrireSession({ ...n, email: n.email || s.email });
    return n.jeton;
  } catch (e) {
    if (e.message === "identifiants") ecrireSession(null); // session révoquée : il faudra se reconnecter
    throw e;
  }
}

async function entetes() {
  const j = await jeton();
  if (!j) throw new Error("non connecte");
  return { apikey: reglages.cle, Authorization: `Bearer ${j}`, "Content-Type": "application/json" };
}

// Envoie des documents (création ou remplacement). docs : [{ chemin, data, maj }]
export async function envoyer(docs) {
  const r = await fetch(`${reglages.url}/rest/v1/docs?on_conflict=chemin`, {
    method: "POST",
    headers: { ...(await entetes()), Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(docs),
  });
  if (!r.ok) throw new Error("envoi " + r.status);
}

// Documents reçus par le serveur après "depuis" (heure du serveur, insensible à l'heure de la tablette).
export async function recevoir(depuis) {
  const filtre = depuis ? `&recu=gt.${encodeURIComponent(depuis)}` : "";
  const r = await fetch(`${reglages.url}/rest/v1/docs?select=chemin,data,maj,recu&order=recu.asc&limit=1000${filtre}`, { headers: await entetes() });
  if (!r.ok) throw new Error("reception " + r.status);
  return r.json();
}

// --- Notifications (iPhone) ---
export async function appelerFonction(nom, action) {
  const r = await fetch(`${reglages.url}/functions/v1/${nom}?action=${encodeURIComponent(action)}`, { method: "POST", headers: await entetes(), body: "{}" });
  if (!r.ok) throw new Error("fonction " + r.status);
  return r.json();
}
export async function enregistrerAbonnement(abonnement) {
  const a = abonnement.toJSON();
  const r = await fetch(`${reglages.url}/rest/v1/abonnements?on_conflict=endpoint`, {
    method: "POST",
    headers: { ...(await entetes()), Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ endpoint: a.endpoint, email: emailConnecte().toLowerCase(), abonnement: a }]),
  });
  if (!r.ok) throw new Error("abonnement " + r.status);
}
