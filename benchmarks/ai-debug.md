# Raiton AI debug benchmark

Généré le 2026-12-21T11:57:02.188Z · Bun 1.5.0 · darwin-x64

Ce rapport couvre la spec 003. Les mesures de performance sont réelles ;
les économies de tokens sont des projections marquées « Estimé ».

### Journal de requêtes — implémentation réelle (µs / opération)

| Opération | p50 | p90 | Taille |
| --- | --- | --- | --- |
| Métadonnées — écriture | 0.687 | 1.052 | 863 o |
| Métadonnées — recherche indexée | 0.153 | 0.159 |  |
| Complet — écriture | 3.115 | 4.107 | 1062 o |
| Complet — recherche indexée | 0.156 | 0.202 |  |
| Sérialisation d'une entrée complète | 3.905 | 9.063 |  |
| Mémoire (1 000 entrées, complètes) | 451 Kio |  | ≤ 8 Mio |

### Journal de requêtes — prototype (µs / opération)

| Opération | p50 | p90 | Taille |
| --- | --- | --- | --- |
| Écriture ring buffer | 0.155 | 0.172 | 331 o |
| Recherche linéaire (1 000 entrées) | 15.405 | 17.300 |  |
| Recherche indexée (Map) | 0.207 | 0.214 |  |
| Sérialisation d'un enregistrement | 1.467 | 1.965 |  |

Référence pile HTTP (spec 001) : **2.831 µs** p50. Surcoût capture métadonnées : **5.48 %** ; capture + sérialisation immédiate : **57.29 %**.

### Artefacts — tokens mesurés (cl100k_base)

| Artefact | Octets | Tokens |
| --- | --- | --- |
| llms.txt | 6198 | 1523 |
| AGENTS.md | 4199 | 983 |
| README.md | 13900 | 3531 |
| tests/fixtures/project/source/controllers/items.controller.ts | 746 | 201 |
| manifeste du projet fixture |  | 2024 |
| routes du projet fixture |  | 795 |
| OpenAPI du projet fixture |  | 1264 |
| sortie explain (échantillon) |  | 408 |
| sortie call (échantillon) |  | 227 |
| rapport verify (échantillon) |  | 138 |
| extrait de logs (échantillon) |  | 299 |
| réponse curl (échantillon) |  | 73 |

### Économie de tokens par scénario (Estimé)

| Scénario | Sans feature | Avec feature | Économie incrémentale | Économie session neuve |
| --- | --- | --- | --- | --- |
| Diagnostiquer un 400 de validation | 1295 | 408 | 68.5 % | 38.9 % |
| Invoquer une route inconnue | 1069 | 227 | 78.8 % | 41.0 % |
| Invoquer une route connue (contexte chaud) | 274 | 227 | 17.2 % | 3.7 % |
| Vérifier les contrats après modification | 1465 | 138 | 90.6 % | 54.2 % |
| Médiane |  |  | 78.8 % | 41.0 % |

Contexte fixe retenu pour la session neuve : **983 tokens** (AGENTS.md seul).

Hypothèses :
- **Diagnostiquer un 400 de validation** : Contrôleur (174) + extrait de logs (299) + routes (486) contre une explication structurée (408).
- **Invoquer une route inconnue** : Contrôleur (174) + routes (486) + réponse curl (73) contre une invocation structurée (227).
- **Invoquer une route connue (contexte chaud)** : Contrôleur (174) + réponse curl (73) contre une invocation structurée (227) : borne basse réaliste.
- **Vérifier les contrats après modification** : OpenAPI (938) + contrôleur (174) contre un rapport de vérification compact (138).

