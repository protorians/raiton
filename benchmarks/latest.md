# Raiton performance benchmark

Généré le 2026-11-28T20:31:37.646Z · Bun 1.4.2 · darwin-x64

Mémoire : **121.7 Mo RSS** · **15.6 Mo heap**

### Routage (µs / requête)

| Scénario | p50 | p90 |
|---|---|---|
| Cible en premier (300 routes) | 0.246 | 0.326 |
| Cible au milieu (300 routes) | 0.261 | 0.285 |
| Cible en dernier (300 routes) | 0.255 | 0.288 |
| Paramétrique /res299/:id | 0.686 | 0.814 |
| 100 routes statiques | 0.276 | 0.359 |
| 1 000 routes statiques | 0.274 | 0.306 |

Ratio ordre (dernier / premier) : **1.03×** · ratio échelle (1 000 / 100) : **0.99×**

### Pile HTTP complète (µs / requête)

| Scénario | p50 | p90 | req/s |
|---|---|---|---|
| 0 route + cible | 3.326 | 8.549 | 203750 |
| 100 routes, cible en premier | 2.737 | 4.474 | 287287 |
| 100 routes, cible en dernier | 3.405 | 8.091 | 192436 |
| 300 routes, cible en premier | 2.813 | 4.221 | 278527 |
| 300 routes, cible en dernier | 2.831 | 4.901 | 260623 |

### Validation de réponse (µs / requête)

| Scénario | p50 | p90 |
|---|---|---|
| Développement (validation active) | 55.982 | 96.938 |
| Production (validation désactivée) | 5.139 | 9.543 |

### Body parser (µs / requête)

| Scénario | p50 | p90 | Octets |
|---|---|---|---|
| Lecture native JSON 547 octets | 0.947 | 3.096 | 534 |
| POST JSON 547 octets (pile complète) | 9.838 | 20.281 | 518 |
| POST JSON 10 Ko (pile complète) | 13.268 | 34.784 | 9984 |

### Démarrage à froid (ms)

| Entrée | p50 |
|---|---|
| Import framework | 63.0 |
| Import decorators | 21.4 |

### HMR et classification

| Scénario | p50 | p90 |
|---|---|---|
| Reload contrôleur 3 routes (ms) | 0.311 | 0.404 |
| Classification 5 000 fichiers (ms) | 1.819 | 3.123 |

### Observabilité

| Mode | p50 (µs) | Surcoût p50 |
|---|---|---|
| off | 3.208 | 0.00 % |
| metrics | 7.407 | 130.89 % |
| traces | 8.331 | 159.69 % |

