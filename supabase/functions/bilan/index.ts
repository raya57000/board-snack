// Fonction serveur « bilan » : envoie le bilan de fin de journée sur les iPhone du gérant et de l'associé.
//   - appelée toutes les 10 minutes par le planificateur (pg_cron) : envoie le bilan dès que la Fermeture
//     est entièrement cochée (à partir de 21h), sinon à 0h30 au plus tard. Un seul bilan par journée.
//   - ?action=cle   : donne la clé publique de notification (la clé secrète reste sur le serveur)
//   - ?action=essai : envoie une notification d'essai aux iPhone du compte connecté
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";
import * as R from "./regles.js";

const PAGES = "https://raya57000.github.io/board-snack/";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Clés de notification : créées une seule fois par le serveur, gardées dans la table privée.
async function cles() {
  const { data } = await sb.from("prive").select("cle, valeur").in("cle", ["vapid_public", "vapid_private"]);
  const m = Object.fromEntries((data || []).map((x: { cle: string; valeur: string }) => [x.cle, x.valeur]));
  if (m.vapid_public && m.vapid_private) return { publique: m.vapid_public, secrete: m.vapid_private };
  const k = webpush.generateVAPIDKeys();
  await sb.from("prive").upsert([{ cle: "vapid_public", valeur: k.publicKey }, { cle: "vapid_private", valeur: k.privateKey }]);
  return { publique: k.publicKey, secrete: k.privateKey };
}

// Heure de Paris, sous forme de Date dont les champs (getHours…) sont ceux de Paris.
function maintenantParis() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return new Date(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
}

// Document de la base, ou à défaut le fichier livré avec l'appli (config, planning).
async function lireDoc(chemin: string, fichier?: string) {
  const { data } = await sb.from("docs").select("data").eq("chemin", chemin).maybeSingle();
  if (data) return data.data;
  if (!fichier) return null;
  try { return await (await fetch(PAGES + fichier)).json(); } catch { return null; }
}

async function envoyer(email: string | null, message: { titre: string; corps: string }) {
  const k = await cles();
  webpush.setVapidDetails("mailto:rayanspinelli@outlook.fr", k.publique, k.secrete);
  let q = sb.from("abonnements").select("endpoint, abonnement");
  if (email) q = q.eq("email", email);
  const { data } = await q;
  let ok = 0;
  for (const a of data || []) {
    try { await webpush.sendNotification(a.abonnement, JSON.stringify({ ...message, url: PAGES })); ok++; }
    catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) await sb.from("abonnements").delete().eq("endpoint", a.endpoint); }
  }
  return ok;
}

function texteBilan(config: any, planning: any, cle: string, etat: any) {
  const b = R.bilan(config, planning, cle, etat);
  const jour = R.cleVersDate(cle).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric" });
  const pas = b.nonFaites.map((t: any) => t.nom);
  const hors = b.temperatures.horsNorme.length;
  let corps = `${b.prog.faites}/${b.prog.total} faites`;
  corps += pas.length ? ` · Pas fait : ${pas.slice(0, 3).join(", ")}${pas.length > 3 ? ` et ${pas.length - 3} autre(s)` : ""}` : " · Tout est fait";
  if (hors) corps += ` · ${hors} température(s) hors norme`;
  return { titre: `Bilan du ${jour}`, corps };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const action = new URL(req.url).searchParams.get("action");
  try {
    if (action === "cle") return json({ publique: (await cles()).publique });

    if (action === "essai") {
      const jeton = (req.headers.get("Authorization") || "").replace("Bearer ", "");
      const { data } = await sb.auth.getUser(jeton);
      const email = data?.user?.email?.toLowerCase();
      if (!email) return json({ erreur: "non connecté" }, 401);
      const n = await envoyer(email, { titre: "Board du snack", corps: "Notification d’essai : tout fonctionne !" });
      return json({ envoyees: n });
    }

    // Passage du planificateur
    const config = await lireDoc("app/config", "config/config.json");
    const planning = await lireDoc("app/planning", "config/planning.json");
    const maintenant = maintenantParis();
    const cle = R.cleJour(maintenant, config?.bascule || "06:00");
    const h = maintenant.getHours(), m = h * 60 + maintenant.getMinutes();
    if (!(h >= 21 || h < 6)) return json({ statut: "pas l'heure" });
    const { data: deja } = await sb.from("bilans_envoyes").select("cle").eq("cle", cle).maybeSingle();
    if (deja) return json({ statut: "déjà envoyé", cle });
    const etat = await lireDoc(`jours/${cle}`);
    if (!etat) return json({ statut: "pas encore de données de la tablette", cle });

    const fermeture = R.tachesDuJour(config, planning, cle, etat).filter((t: any) => t.section === "fermeture" && !t.rappel);
    const fini = fermeture.length > 0 && fermeture.every((t: any) => (etat.coches || {})[t.cle]);
    const limite = h < 6 && m >= 30; // 0h30 passé
    if (!fini && !limite) return json({ statut: "fermeture en cours", cle });

    const message = texteBilan(config, planning, cle, etat);
    const n = await envoyer(null, message);
    await sb.from("bilans_envoyes").insert({ cle, resume: `${message.titre} : ${message.corps}` });
    return json({ statut: "envoyé", cle, envoyees: n, message });
  } catch (e) {
    return json({ erreur: String(e) }, 500);
  }
});
