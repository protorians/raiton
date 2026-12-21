# Benchmarks Raiton

Rapports générés par le harnais de la spec 001 :

```bash
bun run bench          # rapport Markdown + benchmarks/latest.{md,json}
bun run bench --check  # vérifie les budgets spec 001
bun run bench --check --check-observability  # inclut les budgets spec 002
```

Les fichiers `latest.md` et `latest.json` sont remplacés à chaque exécution. Le
protocole, les scénarios et les budgets de référence sont décrits dans le
harnais `scripts/bench.ts`.

Scénarios couverts : routage indexé, pile HTTP complète, validation de réponse,
body parser, démarrage à froid, reload HMR et classification d'artefacts.

## Debug assisté par IA (spec 003)

```bash
bun run bench:ai          # benchmarks/ai-debug.{md,json}
bun run bench:ai --check  # vérifie les budgets de performance
```

Ce harnais mesure le `DebugJournal` livré (métadonnées et capture complète,
index, sérialisation, mémoire) ainsi que le prototype de référence, la taille
en tokens des artefacts du dépôt et les projections d'économie de tokens pour
`call`, `explain` et `verify`. Les mesures de performance sont réelles ; les
économies de tokens sont marquées « Estimé » tant qu'aucune campagne sur agents
réels n'a été exécutée. Le protocole de mesure est décrit dans le harnais
`scripts/bench-ai-debug.ts`.

## Bun 1.5 et AOT (spec 012)

```bash
bun run bench:bun15 --check   # budgets compression/backpressure/helpers
bun run bench:bun15           # écrit benchmarks/bun15.{md,json}
bun run bench:bundle          # inclut la taille de bundle TypeBox (optionnel)
bun run bench:aot --check     # validation profil/options AOT
RAITON_BENCH_AOT_FULL=1 bun run bench:aot   # compile et mesure AOT vs JIT
```

`bench:bun15` mesure le coût nul de la compression désactivée, la compression
gzip/Brotli, la backpressure WebSocket (2000 messages, file bornée), les helpers
`diffText`/`allKeyed` et une estimation RSS du serveur au repos (`Bun.serve`,
tâches de fond inactives). `bench:aot` valide la traduction des options AOT par
défaut et, en mode complet, compare démarrage/taille de l'exécutable AOT au
mode JIT. Les comparaisons multi-versions Bun (1.4/1.5) et Node 22 sont
exécutées par la matrice CI lorsqu'une version antérieure est disponible ; les
chiffres locaux sont archivés dans `benchmarks/aot.{md,json}` et
`benchmarks/bun15.{md,json}`.
