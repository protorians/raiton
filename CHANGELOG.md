## [6.23.2-beta.51](https://github.com/protorians/raiton/compare/v6.23.1-beta.50...v6.23.2-beta.51) (2026-12-21)

### Bug Fixes

* fix(ci): sync and format generated docs during releases ([15af955](https://github.com/protorians/raiton/commit/15af9551beefefad2d69f9c3f8636e2f769187a2))

## [6.23.1-beta.50](https://github.com/protorians/raiton/compare/v6.23.0-beta.49...v6.23.1-beta.50) (2026-12-21)

### Bug Fixes

* fix(test): use os.tmpdir() for temporary test fixtures ([947d5d8](https://github.com/protorians/raiton/commit/947d5d8766e697a68be9d8755a476e7a963dd750))

### Other Changes

* force publishing ([aff8e10](https://github.com/protorians/raiton/commit/aff8e10f592dac76a9a6163c7079a24e9e82d246))

## [6.23.0-beta.49](https://github.com/protorians/raiton/compare/v6.22.0-beta.48...v6.23.0-beta.49) (2026-12-21)

### Features

* feat(bun): integrate Bun 1.5 capabilities (spec 012): explicit dev/prod server modes, HTTP/2 with TLS validation, opt-in compression, bounded WebSocket backpressure, `Bun.FetchSession` outbound sessions, `Bun.Archive` packaging, `Bun.diff`/`Promise.allKeyed` helpers, `Bun.Glob` artifacts and Vite suffix diagnostics.
* feat(build): add `bun check` typecheck preflight and fallback, Bun/esbuild bundler backends, AOT `raiton build --compile` with static artifact registry, `--trim`, `--no-compile-runtime`, `--explain`, `--sourcemap=external`, `--obfuscate`, `--asset`, `--aot-order`, `--disallow-code-generation-from-strings`, archives (`zip`/`tar`/`tar.gz`), `--dts`/`--library`, `index.aot.ts` and the `"aot"` export condition.
* feat(tooling): add `raiton check`, `bunfig.toml`, `check`/`lint`/`fmt` scripts with `--no-script`, generated Bun project smoke (check/lint/fmt/test/build/archive/start/AOT compile), JUnit CI report, runtime capability diagnostics in `doctor`/`inspect`, and Bun 1.5 benchmarks (`bench:bun15`, `bench:aot`).
* feat(security): add opt-in `security.disallowCodeGeneration` (`true`/`"strict"`), Bun >= 1.5 diagnostics and secret-safe diagnostics.

### Migration and limits

* Bun >= 1.5 is recommended; older Bun versions keep compatible features with a non-blocking `BUN_VERSION` diagnostic. Bun-only capabilities fail with explicit codes on Node.js/Deno (never silently).
* `development` is explicit (`raiton dev`/`build -d` vs `raiton start`/`build`); `reusePort` is only explicit.
* HTTP/2 on Bun 1.5 does not support WebSockets, server push or trailers; WebSocket upgrades over HTTP/2 are refused with `426 WEBSOCKET_HTTP2_UNSUPPORTED`.
* AOT requires a static artifact graph (dynamic `import()`/filesystem loading needs `--aot-allow-code-from-disk`); `--obfuscate` strips class names required by DI introspection, and `--no-compile-runtime` requires `bun --aot-program-file` with the same Bun version.
* Password-protected archives are unsupported (`ARCHIVE_PASSWORD_UNSUPPORTED`).

## [6.22.0-beta.48](https://github.com/protorians/raiton/compare/v6.21.3-beta.47...v6.22.0-beta.48) (2026-12-06)

### Features

* feat(pqc): add opt-in post-quantum encryption and signatures ([03ca9c8](https://github.com/protorians/raiton/commit/03ca9c8134c4994e5ff688ef5d6769f3b832260d))

### Bug Fixes

* docs(pqc): document post-quantum encryption ([495d6ef](https://github.com/protorians/raiton/commit/495d6ef14c8b6b321939c4449334aa426d2c4deb))
* perf(pqc): benchmark post-quantum operations ([0027831](https://github.com/protorians/raiton/commit/00278317c9c888f42a52ea3f316b55460ddf6b86))

### Other Changes

* test(pqc): cover envelopes, keys, signatures and runtime ([8465dbf](https://github.com/protorians/raiton/commit/8465dbff51f51cdfc62897eaf371197d70428af6))

## [6.21.3-beta.47](https://github.com/protorians/raiton/compare/v6.21.2-beta.46...v6.21.3-beta.47) (2026-12-06)

### Bug Fixes

* fix(docs): map every local guide to its published page ([d3019d9](https://github.com/protorians/raiton/commit/d3019d998219f49921a21773d53acc54d558305c))

## [6.21.2-beta.46](https://github.com/protorians/raiton/compare/v6.21.1-beta.45...v6.21.2-beta.46) (2026-12-06)

### Bug Fixes

* fix(cli): release watchers when the server fails to boot ([c4dd0cc](https://github.com/protorians/raiton/commit/c4dd0cc45e3ed6a601aed342bccf4f911ba38619))
* fix(cli): exit with the child code when the dev server stops ([22970e7](https://github.com/protorians/raiton/commit/22970e7b0c0933ab71440043ca63bfeda75538a0))
* fix(docs): point diagnostics to the published documentation site ([a8e2230](https://github.com/protorians/raiton/commit/a8e22302e18b6abd8790708c30061c422038b595))

## [6.21.1-beta.45](https://github.com/protorians/raiton/compare/v6.21.0-beta.44...v6.21.1-beta.45) (2026-12-05)

### Bug Fixes

* docs: add repository agent conventions ([23b3bbb](https://github.com/protorians/raiton/commit/23b3bbb6f0adae0e4a2a3bcf6a35243438f3c1aa))

## [6.21.0-beta.44](https://github.com/protorians/raiton/compare/v6.20.2-beta.43...v6.21.0-beta.44) (2026-12-05)

### Features

* feat(controller): versionner les contrôleurs et les routes par décorateur ([81ef0fb](https://github.com/protorians/raiton/commit/81ef0fb528e43ec186f8a6d2d5105341f3167065))

### Bug Fixes

* docs(controller): documenter les décorateurs de versionnement ([c2caf7e](https://github.com/protorians/raiton/commit/c2caf7e77eb02db4657dfc6d582e641d47d819ad))

### Other Changes

* test(controller): couvrir le versionnement des routes ([2025363](https://github.com/protorians/raiton/commit/20253632fc208ebc2708278e9344e2a8172c5539))

## [6.20.2-beta.43](https://github.com/protorians/raiton/compare/v6.20.1-beta.42...v6.20.2-beta.43) (2026-12-05)

### Bug Fixes

* chore(docs): aligner la documentation sur v6.20.1-beta.42 ([12f08f8](https://github.com/protorians/raiton/commit/12f08f85851660e4795b7eca0da0fd44ebd52600))
* docs(branding): nommer les modules horizontaux « Bolts » ([e50e272](https://github.com/protorians/raiton/commit/e50e272564b4d8d3cae1952fe98bec17cf1905b2))

## [6.20.1-beta.42](https://github.com/protorians/raiton/compare/v6.20.0-beta.41...v6.20.1-beta.42) (2026-12-03)

### Bug Fixes

* chore: déclarer la page d'accueil du paquet ([47c8151](https://github.com/protorians/raiton/commit/47c815137958c14d3d2b763d62488b2f598ed17e))
* docs: publier la documentation officielle en anglais ([73a2ed2](https://github.com/protorians/raiton/commit/73a2ed2c163386810cdf53da85fac5726ba6785a))

## [6.20.0-beta.41](https://github.com/protorians/raiton/compare/v6.19.1-beta.40...v6.20.0-beta.41) (2026-12-03)

### Features

* feat: livrer les modules, l'IA, le vault, les kits et les hooks ([ce673f8](https://github.com/protorians/raiton/commit/ce673f888c8de711f5e7b28855c615de856ea7a4))

### Bug Fixes

* docs: documenter les modules, l'IA, le vault, les kits et les hooks ([7a4ad12](https://github.com/protorians/raiton/commit/7a4ad12d412b6b7adfba58ab5c60b2a3815708f3))
* perf(hooks): mesurer le coût d'un hook d'artefact ([4bf9b28](https://github.com/protorians/raiton/commit/4bf9b281cfe13b9271e9a1252ab70eef1b26305f))

### Other Changes

* test: couvrir les modules, les agents, le vault, les kits et les hooks ([2428b2e](https://github.com/protorians/raiton/commit/2428b2e8859e1d4765c86e8a5a5e0faa493dfbe7))

## [6.19.1-beta.40](https://github.com/protorians/raiton/compare/v6.19.0-beta.39...v6.19.1-beta.40) (2026-12-02)

### Bug Fixes

* chore(deps): aligner le template TypeScript sur 7.0.2 ([10536cd](https://github.com/protorians/raiton/commit/10536cd18ef6c4e8930913cb9cfd71bdbd83c7a2))

## [6.19.0-beta.39](https://github.com/protorians/raiton/compare/v6.18.1-beta.38...v6.19.0-beta.39) (2026-12-01)

### Features

* feat(cli): guider les commandes avec des invites et des animations ([36a2dd0](https://github.com/protorians/raiton/commit/36a2dd0f276212ca1482d9fe67cccd01c42b2f83))

### Bug Fixes

* docs(cli): documenter le mode interactif et les animations ([9e1f526](https://github.com/protorians/raiton/commit/9e1f5269bc6dd917c44fbe5bf71e36063461a6ec))

### Other Changes

* test(cli): couvrir les invites et les animations ([0a91e55](https://github.com/protorians/raiton/commit/0a91e55e8e50a4e925bdc1b8cd73636cdc7cc532))

## [6.18.1-beta.38](https://github.com/protorians/raiton/compare/v6.18.0-beta.37...v6.18.1-beta.38) (2026-12-01)

### Bug Fixes

* fix(ci): ignorer un push sans incrément de version ([a282cd4](https://github.com/protorians/raiton/commit/a282cd46c76cc9a876a444553beab3ec4027871d))

### Other Changes

* test(update): dériver la version courante du paquet ([5d90409](https://github.com/protorians/raiton/commit/5d904093eab52abfa6b2fbe763f807ad434054fe))

## [6.18.0-beta.37](https://github.com/protorians/raiton/compare/v6.17.0-beta.36...v6.18.0-beta.37) (2026-12-01)

### Features

* feat(update): livrer la mise à jour depuis les releases GitHub ([26975ab](https://github.com/protorians/raiton/commit/26975abfbba7a56c225da61a50c822b0fc97e594))

### Bug Fixes

* docs(update): documenter les canaux de release et la commande update ([87d2dff](https://github.com/protorians/raiton/commit/87d2dff62f7e723d4d0aa02b5f8b8e2018498ec3))

### Other Changes

* test(update): couvrir la vérification, l'installation et l'audit ([26d1f30](https://github.com/protorians/raiton/commit/26d1f303e6325bcce56728cb718adc00ae23396e))
* ci(release): publier une release GitHub par canal ([6ac5831](https://github.com/protorians/raiton/commit/6ac5831b78fd1adff9c9fa7bdd4e55e916e2fb7e))

## [6.17.0-beta.36](https://github.com/protorians/raiton/compare/v6.16.0-beta.35...v6.17.0-beta.36) (2026-12-01)

### Features

* feat: livrer l'authentification, GraphQL, les files et le CQRS ([f010c11](https://github.com/protorians/raiton/commit/f010c110ec0d49b11503312af2dc140e754ca25f))

### Bug Fixes

* docs: documenter l'authentification, GraphQL, les files et le CQRS ([73c5102](https://github.com/protorians/raiton/commit/73c5102c3360f24abb41c67674eca515fef166b1))

### Other Changes

* test: couvrir l'authentification, GraphQL, les files et le CQRS ([628702c](https://github.com/protorians/raiton/commit/628702cc9a5781b980d6a0ee2271c5f9c66f5209))

## [6.16.0-beta.35](https://github.com/protorians/raiton/compare/v6.15.0-beta.34...v6.16.0-beta.35) (2026-12-01)

### Features

* feat(config): déclarer l'ORM du projet dans la configuration ([9b96a14](https://github.com/protorians/raiton/commit/9b96a141ee18ee6453e0f52fc2010065edb3594a))
* feat(plugin): livrer les plugins décorés et l'artifact .plugin.ts ([fdd0ed8](https://github.com/protorians/raiton/commit/fdd0ed87063fefdff619c949c0c6c4f00cc866b0))
* feat(debug): exposer l'écosystème packages, modules et plugins ([69545de](https://github.com/protorians/raiton/commit/69545ded71af22c7d5ac43c0fbcfbb356a7576d0))

### Bug Fixes

* docs(config): documenter la déclaration ORM du projet ([c9b5dd7](https://github.com/protorians/raiton/commit/c9b5dd798e33eb8d2e6c7f4a71c80dbd00506199))
* docs(cli): renommer main.cli.ts en main.console.ts ([7620ade](https://github.com/protorians/raiton/commit/7620ade0c0534a5e2fa0fe12480f5b1567fd9bf1))
* docs(debug): documenter l'écosystème et les filtres de propriété ([e305216](https://github.com/protorians/raiton/commit/e3052163b5e8b21bf9e0cddcb3770f8409a903bd))
* docs(plugin): documenter les plugins décorés et l'artifact .plugin.ts ([6962d8b](https://github.com/protorians/raiton/commit/6962d8bcee95c77b35b051dc07e4b87d8a2c4114))
* refactor(cli): renommer le manifeste main.cli.ts en main.console.ts ([6a0d2cb](https://github.com/protorians/raiton/commit/6a0d2cba2967dd5055d2cab10d299c38e9343dc7))

### Other Changes

* test(config): couvrir la déclaration ORM de la configuration ([1f2c4fa](https://github.com/protorians/raiton/commit/1f2c4fa4062bc857b1531844c47bea7e30170166))
* test(cli): suivre le renommage main.console.ts ([d141d52](https://github.com/protorians/raiton/commit/d141d5224400c69a094aa4cb57ebf6fc682f3790))
* test(debug): couvrir l'inventaire d'écosystème et les filtres de propriété ([f399d68](https://github.com/protorians/raiton/commit/f399d68368883c4c3be109c51215fdfcc8808b33))
* test(plugin): couvrir les plugins décorés et leur génération ([c7b05c8](https://github.com/protorians/raiton/commit/c7b05c80d83382ac9172b8da5564fe0713ec18b5))

## [6.15.0-beta.34](https://github.com/protorians/raiton/compare/v6.14.0-beta.33...v6.15.0-beta.34) (2026-11-30)

### Features

* feat(cli): charger les commandes personnalisées du projet ([7015c6d](https://github.com/protorians/raiton/commit/7015c6d3c3e8224bfff48226739340147fe1f6eb))

### Bug Fixes

* docs(cli): documenter les commandes personnalisées ([51ea066](https://github.com/protorians/raiton/commit/51ea066d41c06474d5d405cc859d1a150de1f21a))

### Other Changes

* test(cli): couvrir les commandes personnalisées ([a3a9a30](https://github.com/protorians/raiton/commit/a3a9a30fbfe90ce4ebe9ec62135e177438d6e002))

## [6.14.0-beta.33](https://github.com/protorians/raiton/compare/v6.13.0-beta.32...v6.14.0-beta.33) (2026-11-30)

### Features

* feat(generate): générer des kits d'intégration ORM ([cc1c66b](https://github.com/protorians/raiton/commit/cc1c66b8c0287d5d97af8ed883360b4ea86d4aa0))

### Bug Fixes

* docs(specs): retirer les specs 001 et 002 du dépôt ([ea5f7c7](https://github.com/protorians/raiton/commit/ea5f7c7fc52e8c058e2382241186dcb2e6a3f013))
* docs(orm): documenter les kits d'intégration ORM ([cacd8bc](https://github.com/protorians/raiton/commit/cacd8bc89794d9a0a9f286568318d49459fa4f60))

## [6.13.0-beta.32](https://github.com/protorians/raiton/compare/v6.12.0-beta.31...v6.13.0-beta.32) (2026-11-28)

### Features

* feat(mcp): servir les serveurs MCP en streamable HTTP ([8dc8b45](https://github.com/protorians/raiton/commit/8dc8b45714faec06d0a4580639151412d6cb278e))
* feat(cli): durcir les commandes et publier des événements de cycle de vie ([2439a01](https://github.com/protorians/raiton/commit/2439a018f7d725ea693d12248f0955b6a2669293))
* feat(events): livrer le runtime événementiel (spec 005) ([e0c5151](https://github.com/protorians/raiton/commit/e0c51518049402f9126d5c410e1790ccde316279))

### Bug Fixes

* docs(specs): déclarer implémentée la spec 005 de runtime événementiel ([555d131](https://github.com/protorians/raiton/commit/555d1314eccdf25b9304f3f0074e3206b1771263))
* docs: documenter les événements, la CLI et le MCP HTTP ([2ff5d81](https://github.com/protorians/raiton/commit/2ff5d81b0d6188d1bdf5347d7cc4fb8169cbde27))
* perf(events): mesurer les budgets de publication et de dispatch ([bf7bd4a](https://github.com/protorians/raiton/commit/bf7bd4a29967472135b046140fc2072e8d3e7745))
* fix(runtime): charger l'adaptateur de runtime à la demande ([90e946a](https://github.com/protorians/raiton/commit/90e946a6de10dc3415fbdaa75d376f84cada9b0a))

### Other Changes

* test: couvrir les événements, la CLI et le transport MCP HTTP ([4465f11](https://github.com/protorians/raiton/commit/4465f112ea04402c563898f1c0b5a4eb8f605811))

## [6.12.0-beta.31](https://github.com/protorians/raiton/compare/v6.11.1-beta.30...v6.12.0-beta.31) (2026-11-27)

### Features

* feat(bridge): livrer l'artifact bridge pour les artefacts hors convention ([b6dd7d9](https://github.com/protorians/raiton/commit/b6dd7d9c82b137b78b93cb90c807d5e57a635019))

### Bug Fixes

* docs(specs): déclarer implémentée la spec 004 d'artifact bridge ([6f68777](https://github.com/protorians/raiton/commit/6f68777651463f061dbd5a422f9577c4835c1087))
* docs(bridge): documenter la configuration, le manifeste et les diagnostics ([36b5f50](https://github.com/protorians/raiton/commit/36b5f5079a7456384aab2f9a41959fb02e9f07ef))

### Other Changes

* test(bridge): couvrir la découverte, le montage et le rechargement des artefacts ([4dbdc99](https://github.com/protorians/raiton/commit/4dbdc990475b8de6933f675a31edc717176e5dc6))

## [6.11.1-beta.30](https://github.com/protorians/raiton/compare/v6.11.0-beta.29...v6.11.1-beta.30) (2026-11-27)

### Bug Fixes

* docs(specs): retirer les renvois vers la spec 003 non publiée ([4812776](https://github.com/protorians/raiton/commit/481277629ec39729bc072ba01186a67fab7bb142))

## [6.11.0-beta.29](https://github.com/protorians/raiton/compare/v6.10.0-beta.28...v6.11.0-beta.29) (2026-11-27)

### Features

* feat(debug): livrer le debug runtime assisté par IA ([a88e078](https://github.com/protorians/raiton/commit/a88e078ea8046c5961b2faa10c4da61b195faf9e))

### Bug Fixes

* chore(gitignore): ignorer les specs à tous les niveaux ([a5d7d4e](https://github.com/protorians/raiton/commit/a5d7d4e885958d7f1cba55d3f420852c8eca88d4))
* docs(specs): déclarer implémentée la spec 003 de debug runtime ([d10ed61](https://github.com/protorians/raiton/commit/d10ed61332c9bb85328bb12a48f5ebebea9a81c1))
* docs(debug): documenter les commandes, la configuration et le MCP de debug ([1edbfd2](https://github.com/protorians/raiton/commit/1edbfd2cd951f8c1a1e2d24d7aabf59cbfb60db7))
* perf(debug): mesurer le coût du journal et l'économie de tokens du debug ([fe47a5d](https://github.com/protorians/raiton/commit/fe47a5d7763fc4166bfeca97020e4816811b0e0b))

### Other Changes

* test(debug): couvrir le journal, les commandes et le serveur MCP de debug ([6edbd30](https://github.com/protorians/raiton/commit/6edbd30599a2deebad1d4c9a39726e6902e48058))

## Unreleased

### Features

* **plugins**: class-based plugins with `@Plugin()`, dedicated `*.plugin.ts` artifacts discovered by the scan, bridge descriptors accepting decorated classes, DI injection in `setup(scope)`, HMR channel `hmr:plugin`, and scan/bridge/package origin reporting.
* **debug**: AI-assisted runtime debug (spec 003) — `raiton call`, `requests`, `explain`, `replay` and `verify`; bounded in-memory request journal with redaction, timeline, source locations and HMR staleness; HTTP and stdio debug MCP server (`raiton-debug`) with scopes, audit and conformance; enriched, actionable errors; route examples and error documentation in the manifest and OpenAPI; opt-in configuration, local-only defaults and constant-time token protection.
* **events** (spec 005) — typed TypeBox event contracts (`defineEvent`), `@EventSubscriber`/`@OnEvent`, injectable `EventBus`, in-memory and queue transports, Redis Streams and RabbitMQ topic adapters, consumer groups, retries with backoff, DLQ, idempotency stores, ordering by key, transactional outbox relay, scan/bridge/HMR integration, worker mode, manifest and AsyncAPI export, `raiton events` CLI, generators, test harness, metrics/traces and benchmarks.
* **artifact-bridge** (spec 004) — auto-discovered `artifacts.bridge.ts`, metadata-based classification for package/local/non-conventional artifacts, middleware and hooks descriptors, plugin delegation, direct-dependency `package.json#raiton.artifacts` discovery, stable bridge diagnostics, manifest/CLI origin reporting, hot reload with bridge-owned route tracking, and Node.js compiled bridge output (`artifacts.bridge.mjs`).

## [6.10.0-beta.28](https://github.com/protorians/raiton/compare/v6.8.9-beta.25...v6.10.0-beta.28) (2026-11-27)

### Features

* feat: contrats, manifeste, MCP, observabilité, CLI et optimisation des performances (#21) ([2131645](https://github.com/protorians/raiton/commit/2131645c5c4f1d32a762c811d444e1d8fabb2833))

### Bug Fixes

* chore(gitignore): ancrer l'ignore des specs à la racine du dépôt ([41cc1d8](https://github.com/protorians/raiton/commit/41cc1d871c01c65b9c17b0b52a38f2b88b4db0fb))

## [6.9.1-beta.27](https://github.com/protorians/raiton/compare/v6.9.0-beta.26...v6.9.1-beta.27) (2026-11-27)

### Bug Fixes

* chore(ci): calibre les budgets de benchmark sur les runners partagés ([1f5586d](https://github.com/protorians/raiton/commit/1f5586d98bc7b04e29755090a2009dd3f645945b))
* perf(framework): accélère le routage, le pipeline HTTP et le démarrage ([25e9dfb](https://github.com/protorians/raiton/commit/25e9dfbe4dac7dd0983340e530d87061ded2f335))

### Other Changes

* test(perf): ajoute les benchmarks et les tests de non-régression ([4c28bbf](https://github.com/protorians/raiton/commit/4c28bbf857068271ec444c5fdfc2bea7b5148343))

## [6.9.0-beta.26](https://github.com/protorians/raiton/compare/v6.8.9-beta.25...v6.9.0-beta.26) (2026-11-27)

### Features

* **config**: `.ts`/`.mts`/`.cts` loading first, field-level validation, published JSON Schema and generated declarations for the package `types` entry. ([5c60a27](https://github.com/protorians/raiton/commit/5c60a27786751af16e17d4bedded54f6f10dc497))
* **contracts**: schema-first `raiton/contracts` (TypeBox) feeding runtime validation, types, OpenAPI and the generated client; `@Input`/`@Output`; stable `VALIDATION_ERROR` payloads; development-only output validation. ([e22328e](https://github.com/protorians/raiton/commit/e22328ed35ca74dfb575c6a05797f4852dc952eb))
* **manifest**: versioned project inventory (routes, artifacts, DI graph, config, env, MCP tools, source locations), published JSON Schema and HMR cache invalidation. ([efb8550](https://github.com/protorians/raiton/commit/efb85501382237dfcbb5b9a38f5e58816f982e7f))
* **mcp**: stdio transport, shared HTTP/stdio conformance suite, input/output schemas, safety annotations, default-deny destructive tools, scopes, audit with secret redaction and rate limiting. ([ce68d66](https://github.com/protorians/raiton/commit/ce68d669c38f64fe8a3189649d0792db560c7af2))
* **observability**: correlation ids, Prometheus metrics, OTLP traces, stable error catalogue, readiness and bounded graceful shutdown. ([899fed9](https://github.com/protorians/raiton/commit/899fed91afed36f663aa6d68e0c4b1528c8ee484))
* **discoverability**: development page (`/__dev`), route suggestions on 404, default Redoc OpenAPI UI. ([899fed9](https://github.com/protorians/raiton/commit/899fed91afed36f663aa6d68e0c4b1528c8ee484))
* **cli**: `new`, `generate`, `routes`, `inspect`, `why`, `doctor`, `openapi export`, `client`, `contract check|snapshot`, `mcp list|inspect|test|serve|conformance`, `docs agents` with JSON output, stable exit codes and dry-run. ([7390572](https://github.com/protorians/raiton/commit/73905720187e251fc0b39b93bcf60d8961650112))
* **docs**: French/English guides, executable recipes, `llms.txt`, `llms-full.txt`, `AGENTS.md`, `CLAUDE.md` and generated references. ([030e996](https://github.com/protorians/raiton/commit/030e99668c18b3f78bc66bb3c103bf6d4ac4c7c3))

### Bug Fixes

* `Application.handle` now honours `statusCode` carried by plain response objects (health checks).
* OpenAPI UI no longer sends an empty body; a default UI is provided.
* The project bootstrapper no longer installs the body parser twice or starts the scheduler outside serving mode.

### Build

* Publish generated type declarations and update scripts, npm ignores and the CI workflow. ([3d8ec11](https://github.com/protorians/raiton/commit/3d8ec11ece759ceca5f26abc168e72f07ec485f1))

## [6.8.9-beta.25](https://github.com/protorians/raiton/compare/v6.8.8-beta.24...v6.8.9-beta.25) (2026-11-26)

### Bug Fixes

* fix(framework): sécurise le rechargement HMR des middlewares et hooks ([08bb7ef](https://github.com/protorians/raiton/commit/08bb7efb2665dce0af607694fffdbd691751d1aa))

## [6.8.8-beta.24](https://github.com/protorians/raiton/compare/v6.8.7-beta.22...v6.8.8-beta.24) (2026-10-30)

### Bug Fixes

* fix:version ([66e4a81](https://github.com/protorians/raiton/commit/66e4a81d212a72fbcc947775d97ef20f09ac5989))

## [6.8.7-beta.22](https://github.com/protorians/raiton/compare/v6.8.6-beta.21...v6.8.7-beta.22) (2026-10-30)

### Bug Fixes

* chore(test): ajoute le script test (bun test) ([4b25595](https://github.com/protorians/raiton/commit/4b2559542894fed96ba6deef38427f197d3e5da9))
* fix(core): retrouve l'artefact décoré parmi les exports nommés ([3f60b91](https://github.com/protorians/raiton/commit/3f60b914851cd920b96376d04be3efde9f968a95))

## [6.8.6-beta.21](https://github.com/protorians/raiton/compare/v6.8.3-beta.19...v6.8.6-beta.21) (2026-10-22)

### Bug Fixes

* fix:version ([3d9f1bf](https://github.com/protorians/raiton/commit/3d9f1bf1f64e58e729aa92696bc7a3868c621fdd))
* chore(release): v6.8.4-beta.20 [skip ci] ([3c6074e](https://github.com/protorians/raiton/commit/3c6074e47a6d399f67eebc624fc13275f88b5403))
* fix(framework): détecte la véritable adresse LAN du serveur ([c5583a6](https://github.com/protorians/raiton/commit/c5583a6b5083280a9c5fe9fa015286c7085a9453))

## [6.8.4-beta.20](https://github.com/protorians/raiton/compare/v6.8.3-beta.19...v6.8.4-beta.20) (2026-10-22)

### Bug Fixes

* fix(framework): détecte la véritable adresse LAN du serveur ([c5583a6](https://github.com/protorians/raiton/commit/c5583a6b5083280a9c5fe9fa015286c7085a9453))

## [6.8.3-beta.19](https://github.com/protorians/raiton/compare/v6.8.2-beta.18...v6.8.3-beta.19) (2026-10-10)

### Bug Fixes

* fix(framework): DataTransferObject tolère un corps absent ([13926ab](https://github.com/protorians/raiton/commit/13926ab9f45aaa56a27b46ffc1e923a2876f6ad1))

## [6.8.2-beta.18](https://github.com/protorians/raiton/compare/v6.8.1-beta.17...v6.8.2-beta.18) (2026-10-08)

### Bug Fixes

* chore(package): update @types/bun to 1.4.2 and typescript to 7.0.2 ([b32054d](https://github.com/protorians/raiton/commit/b32054da6ece5866315abb896404d2cee5b80947))

## [6.8.1-beta.17](https://github.com/protorians/raiton/compare/v6.7.0-beta.15...v6.8.1-beta.17) (2026-09-26)

### Bug Fixes

* fix(package): remove period from description in package.json ([894ee9b](https://github.com/protorians/raiton/commit/894ee9b6471392d9743c030e7cd176c64dff3071))

### Other Changes

* Add task scheduler and improve dependency injection logging (#20) ([05cd0c9](https://github.com/protorians/raiton/commit/05cd0c9774d242ee24697b14e9ea52b94cbbb663))

## [6.8.0-beta.16](https://github.com/protorians/raiton/compare/v6.7.0-beta.15...v6.8.0-beta.16) (2026-09-26)

### Features

* feat(scheduler): add task scheduler with decorators, queue backends, and HMR support ([63069d6](https://github.com/protorians/raiton/commit/63069d696f122e8def2a041718467848644e3e62))

### Bug Fixes

* refactor(injection): log a trace when a dependency is not registered ([567d5b4](https://github.com/protorians/raiton/commit/567d5b4e29b9e3d8e45a1a16d378a0881e4df599))

## [6.7.0-beta.15](https://github.com/protorians/raiton/compare/v6.6.0-beta.14...v6.7.0-beta.15) (2026-09-09)

### Features

* feat: add HTTP cache system with `@Cache()` decorator, `CacheManager`, and ETag support (#19) ([3cbafa5](https://github.com/protorians/raiton/commit/3cbafa5d38ba4db223f17664726b28790ad15c5a))

### Other Changes

* Merge pull request #18 ([0bab971](https://github.com/protorians/raiton/commit/0bab971d90cb6a329859c8d24929c67a3a2d9518))

## [6.6.0-beta.14](https://github.com/protorians/raiton/compare/v6.5.0-beta.13...v6.6.0-beta.14) (2026-09-04)

### Features

* feat: add DI artifact loading with artifact classification and timestamp-based caching ([fa30f50](https://github.com/protorians/raiton/commit/fa30f501a49161559faea0ca594de56edba45916))
* feat: add health-check support with default endpoint, decorator, and customizable configurations (#17) ([c6ca71d](https://github.com/protorians/raiton/commit/c6ca71dc62c99ce5ee0ec77de3bada333fcddfe6))
* feat: Add CSRF protection middleware and improve related utilities (#16) ([de401f4](https://github.com/protorians/raiton/commit/de401f49a71af4088426990007934fa354ad0549))
* feat: add DI artifact loading with artifact classification and timestamp-based caching ([eed2a57](https://github.com/protorians/raiton/commit/eed2a5798d1b692718a5fc1d28ab34a408012a59))
* feat: add health-check support with default endpoint, decorator, and customizable configurations (#17) ([69c6a62](https://github.com/protorians/raiton/commit/69c6a62106d9eaf47eae2637a3816082fa7efdd9))

### Bug Fixes

* chore(workflows): allow non-conventional commits in publish step ([792adff](https://github.com/protorians/raiton/commit/792adff7555042da6a427bd57e2410df8f8c300d))
* docs(user-guide): recommend import type for type-only symbols ([6d2655b](https://github.com/protorians/raiton/commit/6d2655b8f682b48b1a846f63ba764bb27e3e9629))
* docs(user-guide): recommend import type for type-only symbols ([98afa0f](https://github.com/protorians/raiton/commit/98afa0f6f62db8fecdb0fe62b1463f47d8777618))

### Other Changes

* Merge remote-tracking branch 'origin/beta' into beta ([d312e8a](https://github.com/protorians/raiton/commit/d312e8ad801ebf0a14687e28b80d5f022c1e543f))
* Add CSRF protection middleware and improve related utilities (#16) ([ba48340](https://github.com/protorians/raiton/commit/ba4834036ef0a4e363d36135dbba82b12b3638b7))

## [6.5.0-beta.13](https://github.com/protorians/raiton/compare/v6.4.0-beta.12...v6.5.0-beta.13) (2026-09-03)

### Features

* feat: integrate MCP (Model Context Protocol) support, including server registration, routing, OpenAPI documentation, and artifact handling ([436464c](https://github.com/protorians/raiton/commit/436464c166b8123a291b868e48b711866f09bc8b))

## [6.4.0-beta.12](https://github.com/protorians/raiton/compare/v6.3.1-beta.11...v6.4.0-beta.12) (2026-09-02)

### Features

* feat: add HTTPS configuration with certificate management, auto-generation, and runtime support ([0e9aacb](https://github.com/protorians/raiton/commit/0e9aacb74a37db61a3b57dcf0a12cf64f8ae61cb))

### Bug Fixes

* refactor: improve HTTPS certificate generation and refine routing configuration handling ([8206e6f](https://github.com/protorians/raiton/commit/8206e6f2e98208c49d0ecdb55bb06d93d623191f))
* refactor: include `mcp` in artifact registration list ([7ccc5b9](https://github.com/protorians/raiton/commit/7ccc5b9d8fa3d01ec0ee2d3a86c5f985e5ca752f))

## [6.3.1-beta.11](https://github.com/protorians/raiton/compare/v6.3.0-beta.10...v6.3.1-beta.11) (2026-08-30)

### Bug Fixes

* refactor: improve `env` function type handling and ensure consistent value parsing ([f855d1e](https://github.com/protorians/raiton/commit/f855d1effc6c8c81beef73dbbaccbcbe7bcc9cc1))

## [6.3.0-beta.10](https://github.com/protorians/raiton/compare/v6.1.1-beta.5...v6.3.0-beta.10) (2026-08-29)

### Features

* feat: add postinstall script for Windows compatibility and bin file permissions setup ([8a819e4](https://github.com/protorians/raiton/commit/8a819e44d71e0208b00457264e668fc4570cd573))

### Bug Fixes

* refactor: enhance version updater with tag synchronization, changelog generation, and improved commit handling ([6000800](https://github.com/protorians/raiton/commit/600080096ed1fe8ce07e5acd605bff5af849eee7))
* refactor: optimize route matching to prioritize matches with fewer parameters ([add1559](https://github.com/protorians/raiton/commit/add1559589501db8e2e665677524993aede93d55))
* fix: correct path resolution in postinstall script ([52b6c67](https://github.com/protorians/raiton/commit/52b6c67770d9be81eea1f13cffc1c6dfdea4a582))
* refactor: migrate postinstall script to TypeScript and update package.json accordingly ([041d041](https://github.com/protorians/raiton/commit/041d041b0a062aebd6acf5de0918045b4f8453ec))
* refactor: clean up version updater with consistent formatting, minor readability improvements, and extended type handling ([4789d8b](https://github.com/protorians/raiton/commit/4789d8b5d65da0638f5f63162294c3a573c90bc9))
* refactor: update injection container logging to use `Logger.info` for clear operation messaging ([a656751](https://github.com/protorians/raiton/commit/a65675180e58d6bd90413c61268099dac887de8d))
* refactor: improve version updater with upstream branch detection, enhanced commit range parsing, and base overrides for CI usage ([dc264e7](https://github.com/protorians/raiton/commit/dc264e74d65bb6007891734dd71a0a35282ef59e))
* refactor: improve version updater with upstream branch detection, enhanced commit range parsing, and base overrides for CI usage ([1ac6eee](https://github.com/protorians/raiton/commit/1ac6eeee8b8bfe6b12b685a1fd51a392bc73a15d))
* refactor: enhance version updater with validation, logging improvements, and support for non-conventional commits ([e8b3b86](https://github.com/protorians/raiton/commit/e8b3b86540663117f1c0e770593f7563cd18661c))
* refactor: overhaul version updater to support pre-releases, conventional commits, and enhanced CLI functionality ([b9e8d28](https://github.com/protorians/raiton/commit/b9e8d281387670ff19474b55d073708595cd201e))

### Other Changes

* release: downgrade version to 6.2.2-beta.9 ([2ffca7b](https://github.com/protorians/raiton/commit/2ffca7b081106ad1b284c222e3e8419345b3704e))
* release: bump version to 6.1.3-beta.7 ([bc82e15](https://github.com/protorians/raiton/commit/bc82e15fece69bf3074d9e1831651801bf458b12))

# [1.0.0-alpha.4](https://github.com/protorians/raiton/compare/v1.0.0-alpha.3...v1.0.0-alpha.4) (2026-02-17)

## Breaking Changes
### Bug Fixes

* remove emojis from README section titles for consistency ([8d604ee](https://github.com/protorians/raiton/commit/8d604eec0825bfdf172988ee9fe662076b7e46be))
* remove unused Fastify dependencies and deprecate parameter handling utilities ([282db2c](https://github.com/protorians/raiton/commit/282db2cb4baeb52b816e1444f9d618570a073443))
* update `.releaserc.json` to refine branch configurations and format `assets` array ([0f803c0](https://github.com/protorians/raiton/commit/0f803c08d03549bd28ef9e61fe9c6c121d2f781d))
* update keywords in `package.json` and reset version to `0.0.0` ([44f7c85](https://github.com/protorians/raiton/commit/44f7c858330fc5455260d66d05b78a5a33d388f8))


### Features

* add `NODE_AUTH_TOKEN` to `publish.yml` for semantic-release environment setup ([44a561b](https://github.com/protorians/raiton/commit/44a561b60bc3f35ae59bb404c343ef56baab4d26))
* enable provenance support in `package.json` and `.releaserc.json` ([b5db171](https://github.com/protorians/raiton/commit/b5db171a84150aefc2978b37c5d3544b5769b160))
* make package public and fix `publish.yml` token variable ([0293ee6](https://github.com/protorians/raiton/commit/0293ee629e444be0d90823896ea57212743d357d))
* remove redundant comments from `publish.yml` workflow ([37ddce9](https://github.com/protorians/raiton/commit/37ddce94356dba8f2c2d5e87af7fc3ade4ca3cf5))

# [1.0.0-alpha.3](https://github.com/protorians/raiton/compare/v1.0.0-alpha.2...v1.0.0-alpha.3) (2026-02-17)


### Bug Fixes

* extend `ChildProcess` types to include `ChildProcessWithoutNullStreams` and adjust `Logger` for optional child process PID ([e1e7e17](https://github.com/protorians/raiton/commit/e1e7e17ddd921da5f09cf3240f06a64fddd274f5))
* refactor runtime detection in `CliTools` and streamline imports in bin files ([b431aa3](https://github.com/protorians/raiton/commit/b431aa31d86e2ef480fbafa8a2cfbb5ae6a4c640))
* remove unused HMR and artifact modules, refactor thread lifecycle, and optimize artifact initialization in application core ([af88e34](https://github.com/protorians/raiton/commit/af88e341ba8c695b3a9817d450845e25bb004b9e))
* remove unused SDK modules, rework artifacts handling, and enhance parametrable decorators ([ddc6d35](https://github.com/protorians/raiton/commit/ddc6d35cd070e25f0da19185e776feead0843ad0))
* remove unused types, streamline imports, and enhance type definitions with Lifecycle interfaces ([5ef2e46](https://github.com/protorians/raiton/commit/5ef2e46ecec191c1e51d79c997ebe2f8244dc7fc))


### Features

* add `class-validator` dependency and update README to remove Deno beta references ([a616086](https://github.com/protorians/raiton/commit/a616086652d437d0763d7c8313150c56ee4d11d9))
* add basic `deno.json` with imports and tasks configuration ([e31b024](https://github.com/protorians/raiton/commit/e31b02414bc4378a7125678fe88268f57367c646))
* add global runtime detection constants for Bun and Deno in `constants.ts` ([c63ac8e](https://github.com/protorians/raiton/commit/c63ac8e36089e58856c180706c89b51390ae850f))
* introduce HTTP response handling modules with enums, exceptions, and utilities for streamlined error management and parameterized responses ([e1c5fa3](https://github.com/protorians/raiton/commit/e1c5fa3cc00fd7e7ce61ac44243483c2127f1dfe))

# [1.0.0-alpha.2](https://github.com/protorians/raiton/compare/v1.0.0-alpha.1...v1.0.0-alpha.2) (2026-02-16)


### Bug Fixes

* `CliTools`: add support for Deno runtime, improve runtime detection, and adjust spawn logic for `.ts` file handling ([71c506a](https://github.com/protorians/raiton/commit/71c506afcbb4ec3acffec8d4b36934afa8d0b6b3))

# 1.0.0-alpha.1 (2026-02-16)


### Bug Fixes

* Add `pnpm-lock.yaml` for dependency management ([86dab7e](https://github.com/protorians/raiton/commit/86dab7ee712bcf72024687f59ada9974af9bdbe4))
* lazy-initialize `_container` in `GraftsRegistry` to optimize resource usage ([2847249](https://github.com/protorians/raiton/commit/2847249a70e08957ae618421bab11e68d126f057))
* update log method in `BuildCommand`, add `LBadge` for improved log formatting ([63d1126](https://github.com/protorians/raiton/commit/63d11265a65af60e47e07053376c87dd541a5fbb))


### Features

* add `IGlobalGrafts` interface definition ([72585ed](https://github.com/protorians/raiton/commit/72585ed24c3c1b4e84626fca92ad9d9303a33061))
* add CLI commands and bootstrap logic for the `Raiton` framework ([61d6565](https://github.com/protorians/raiton/commit/61d6565e6b6f4f2eaeaf65e2878c0f24936bfd68))
* add constants for framework modularization ([98bae11](https://github.com/protorians/raiton/commit/98bae1177e2b458a1e1925e151f1844db50b78c5))
* add enums for framework modularization ([087864f](https://github.com/protorians/raiton/commit/087864f89f8a5d87746f5595ca3c148145473044))
* add process event handling and environment configuration setup ([93fc142](https://github.com/protorians/raiton/commit/93fc142bde480cd166e1f2681644768692fcecf7))
* add Swagger HTML page plugin for API documentation ([d287757](https://github.com/protorians/raiton/commit/d2877576d7a310ba814aa7c4b7790271582a20bf))
* add type definitions for core application structures ([c756482](https://github.com/protorians/raiton/commit/c75648245c7f7e2f2d25350c04e2dc0e4f5e3109))
* add utility functions for framework ([b947207](https://github.com/protorians/raiton/commit/b947207afe37e9a876fe6f86facc081ce4fbb0de))
* implement core modules for `Raiton` framework ([89c1288](https://github.com/protorians/raiton/commit/89c12886a300015da603cda57f9dbbcd5394962a))
* implement framework core modules and utilities ([085da37](https://github.com/protorians/raiton/commit/085da37d03399f1732d463763302d67df85848b1))
* integrate `bodyParserPlugin` into application setup, refine `ControllerMeta` structure, and clean up router handler logging ([3dc29b9](https://github.com/protorians/raiton/commit/3dc29b9d203fd1d56cd22de65f58dc6c9353566a))
* introduce decorators for framework modularization ([e90e5fb](https://github.com/protorians/raiton/commit/e90e5fb017325115594985844328ac4d0542ccc5))

## [0.0.2](https://github.com/protorians/raiton/compare/v0.0.1...v0.0.2) (2025-12-30)


### Bug Fixes

* update `.releaserc.json` to refine branch configurations and format `assets` array ([0f803c0](https://github.com/protorians/raiton/commit/0f803c08d03549bd28ef9e61fe9c6c121d2f781d))

# 1.0.0 (2025-12-30)


### Bug Fixes

* remove unused Fastify dependencies and deprecate parameter handling utilities ([282db2c](https://github.com/protorians/raiton/commit/282db2cb4baeb52b816e1444f9d618570a073443))
* update keywords in `package.json` and reset version to `0.0.0` ([44f7c85](https://github.com/protorians/raiton/commit/44f7c858330fc5455260d66d05b78a5a33d388f8))


### Features

* add `NODE_AUTH_TOKEN` to `publish.yml` for semantic-release environment setup ([44a561b](https://github.com/protorians/raiton/commit/44a561b60bc3f35ae59bb404c343ef56baab4d26))
* enable provenance support in `package.json` and `.releaserc.json` ([b5db171](https://github.com/protorians/raiton/commit/b5db171a84150aefc2978b37c5d3544b5769b160))
* make package public and fix `publish.yml` token variable ([0293ee6](https://github.com/protorians/raiton/commit/0293ee629e444be0d90823896ea57212743d357d))
* remove redundant comments from `publish.yml` workflow ([37ddce9](https://github.com/protorians/raiton/commit/37ddce94356dba8f2c2d5e87af7fc3ade4ca3cf5))

## [1.1.1](https://github.com/protorians/raiton/compare/v1.1.0...v1.1.1) (2025-12-30)


### Bug Fixes

* remove unused Fastify dependencies and deprecate parameter handling utilities ([282db2c](https://github.com/protorians/raiton/commit/282db2cb4baeb52b816e1444f9d618570a073443))

# [1.1.0](https://github.com/protorians/raiton/compare/v1.0.0...v1.1.0) (2025-12-30)


### Features

* enable provenance support in `package.json` and `.releaserc.json` ([b5db171](https://github.com/protorians/raiton/commit/b5db171a84150aefc2978b37c5d3544b5769b160))

# 1.0.0 (2025-12-30)


### Features

* add `NODE_AUTH_TOKEN` to `publish.yml` for semantic-release environment setup ([44a561b](https://github.com/protorians/raiton/commit/44a561b60bc3f35ae59bb404c343ef56baab4d26))
* make package public and fix `publish.yml` token variable ([0293ee6](https://github.com/protorians/raiton/commit/0293ee629e444be0d90823896ea57212743d357d))
* remove redundant comments from `publish.yml` workflow ([37ddce9](https://github.com/protorians/raiton/commit/37ddce94356dba8f2c2d5e87af7fc3ade4ca3cf5))

# 1.0.0-beta.1 (2025-12-30)


### Bug Fixes

* Add `pnpm-lock.yaml` for dependency management ([86dab7e](https://github.com/protorians/raiton/commit/86dab7ee712bcf72024687f59ada9974af9bdbe4))
* lazy-initialize `_container` in `GraftsRegistry` to optimize resource usage ([2847249](https://github.com/protorians/raiton/commit/2847249a70e08957ae618421bab11e68d126f057))
* update log method in `BuildCommand`, add `LBadge` for improved log formatting ([63d1126](https://github.com/protorians/raiton/commit/63d11265a65af60e47e07053376c87dd541a5fbb))


### Features

* add `IGlobalGrafts` interface definition ([72585ed](https://github.com/protorians/raiton/commit/72585ed24c3c1b4e84626fca92ad9d9303a33061))
* add CLI commands and bootstrap logic for the `Raiton` framework ([61d6565](https://github.com/protorians/raiton/commit/61d6565e6b6f4f2eaeaf65e2878c0f24936bfd68))
* add constants for framework modularization ([98bae11](https://github.com/protorians/raiton/commit/98bae1177e2b458a1e1925e151f1844db50b78c5))
* add enums for framework modularization ([087864f](https://github.com/protorians/raiton/commit/087864f89f8a5d87746f5595ca3c148145473044))
* add process event handling and environment configuration setup ([93fc142](https://github.com/protorians/raiton/commit/93fc142bde480cd166e1f2681644768692fcecf7))
* add Swagger HTML page plugin for API documentation ([d287757](https://github.com/protorians/raiton/commit/d2877576d7a310ba814aa7c4b7790271582a20bf))
* add type definitions for core application structures ([c756482](https://github.com/protorians/raiton/commit/c75648245c7f7e2f2d25350c04e2dc0e4f5e3109))
* add utility functions for framework ([b947207](https://github.com/protorians/raiton/commit/b947207afe37e9a876fe6f86facc081ce4fbb0de))
* implement core modules for `Raiton` framework ([89c1288](https://github.com/protorians/raiton/commit/89c12886a300015da603cda57f9dbbcd5394962a))
* implement framework core modules and utilities ([085da37](https://github.com/protorians/raiton/commit/085da37d03399f1732d463763302d67df85848b1))
* integrate `bodyParserPlugin` into application setup, refine `ControllerMeta` structure, and clean up router handler logging ([3dc29b9](https://github.com/protorians/raiton/commit/3dc29b9d203fd1d56cd22de65f58dc6c9353566a))
* introduce decorators for framework modularization ([e90e5fb](https://github.com/protorians/raiton/commit/e90e5fb017325115594985844328ac4d0542ccc5))

# [1.0.0-alpha.4](https://github.com/protorians/raiton/compare/v1.0.0-alpha.3...v1.0.0-alpha.4) (2025-12-30)


### Bug Fixes

* update log method in `BuildCommand`, add `LBadge` for improved log formatting ([63d1126](https://github.com/protorians/raiton/commit/63d11265a65af60e47e07053376c87dd541a5fbb))


### Features

* integrate `bodyParserPlugin` into application setup, refine `ControllerMeta` structure, and clean up router handler logging ([3dc29b9](https://github.com/protorians/raiton/commit/3dc29b9d203fd1d56cd22de65f58dc6c9353566a))

# [1.0.0-alpha.3](https://github.com/protorians/raiton/compare/v1.0.0-alpha.2...v1.0.0-alpha.3) (2025-12-23)


### Bug Fixes

* lazy-initialize `_container` in `GraftsRegistry` to optimize resource usage ([2847249](https://github.com/protorians/raiton/commit/2847249a70e08957ae618421bab11e68d126f057))

# [1.0.0-alpha.2](https://github.com/protorians/raiton/compare/v1.0.0-alpha.1...v1.0.0-alpha.2) (2025-12-22)


### Features

* add `IGlobalGrafts` interface definition ([72585ed](https://github.com/protorians/raiton/commit/72585ed24c3c1b4e84626fca92ad9d9303a33061))
* add CLI commands and bootstrap logic for the `Raiton` framework ([61d6565](https://github.com/protorians/raiton/commit/61d6565e6b6f4f2eaeaf65e2878c0f24936bfd68))
* add constants for framework modularization ([98bae11](https://github.com/protorians/raiton/commit/98bae1177e2b458a1e1925e151f1844db50b78c5))
* add enums for framework modularization ([087864f](https://github.com/protorians/raiton/commit/087864f89f8a5d87746f5595ca3c148145473044))
* add process event handling and environment configuration setup ([93fc142](https://github.com/protorians/raiton/commit/93fc142bde480cd166e1f2681644768692fcecf7))
* add Swagger HTML page plugin for API documentation ([d287757](https://github.com/protorians/raiton/commit/d2877576d7a310ba814aa7c4b7790271582a20bf))
* add type definitions for core application structures ([c756482](https://github.com/protorians/raiton/commit/c75648245c7f7e2f2d25350c04e2dc0e4f5e3109))
* add utility functions for framework ([b947207](https://github.com/protorians/raiton/commit/b947207afe37e9a876fe6f86facc081ce4fbb0de))
* implement core modules for `Raiton` framework ([89c1288](https://github.com/protorians/raiton/commit/89c12886a300015da603cda57f9dbbcd5394962a))
* implement framework core modules and utilities ([085da37](https://github.com/protorians/raiton/commit/085da37d03399f1732d463763302d67df85848b1))
* introduce decorators for framework modularization ([e90e5fb](https://github.com/protorians/raiton/commit/e90e5fb017325115594985844328ac4d0542ccc5))

# 1.0.0-alpha.1 (2025-12-04)


### Bug Fixes

* Add `pnpm-lock.yaml` for dependency management ([86dab7e](https://github.com/protorians/sentient-cli/commit/86dab7ee712bcf72024687f59ada9974af9bdbe4))
