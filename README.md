# Board du snack (V0.0001)

Tablette Android toujours allumée qui affiche les tâches du jour (ouverture, prépa, au calme, fermeture).
L'équipe coche en un tap. Le gérant suit l'avancement et gère planning et mémos depuis son téléphone.

**La tablette marche à 100 % sans internet.** Internet sert seulement à synchroniser avec le téléphone.

## Liens
- APK tablette (toujours la dernière version) : `https://github.com/<compte>/board-snack/releases/latest/download/board-snack.apk`
- Page du gérant (téléphone) : `https://<compte>.github.io/board-snack/`

## Où modifier quoi (aucun code à toucher)
| Quoi | Fichier |
|---|---|
| Tâches fixes, sections, prénoms, couleurs, heure de bascule | `www/config/config.json` |
| Planning de départ (tâches de la semaine) | `www/config/planning.json` (ensuite géré depuis l'appli) |
| Adresse du serveur de synchro | `www/config/serveur.json` |

## Organisation du code
- `www/js/regles.js` : toutes les règles (bascule de jour, reports, progression, mémos). Testées dans `tests/`.
- `www/js/stockage.js` : copie locale (source de vérité) + synchronisation en arrière-plan.
- `www/js/serveur.js` : échanges avec le serveur (Supabase).
- `www/js/board/` : écran de la tablette. `www/js/gerant/` : écrans du gérant.
- `android/` : coque Android (plein écran, paysage, écran allumé, relance après plantage, écran d'accueil).
- `supabase/installation.sql` : création de la table de synchro, à coller une fois dans Supabase.

## Code gérant sur la tablette
Bouton « Gérant » en bas à gauche. Code par défaut : `0000` (à changer dans Réglages).

## Tests
`node --test tests/regles.test.js`
