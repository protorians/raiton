# MCP (Model Context Protocol)

> **Navigation :** [← sockets](sockets.md) | [scheduler →](scheduler.md)

Raiton permet de créer un serveur **MCP (Model Context Protocol)** facilement, avec des décorateurs, et de le faire coexister avec le serveur HTTP et les sockets sur le même processus et le même port.

## De quoi s’agit-il

MCP est un protocole qui expose des **outils (tools)**, des **prompts** et des **ressources (resources)** à des clients IA (assistants, agents, IDE…). Raiton implémente le transport **Streamable HTTP** : un simple endpoint qui accepte des requêtes JSON-RPC `POST`, identique au reste de l’API.

## Pourquoi utilisé

- exposer une logique applicative existante à des assistants IA
- réutiliser les services et l’injection de dépendances existants
- cohabiter avec les contrôleurs HTTP et les sockets sans serveur séparé
- bénéficier du HMR, des artifacts et d’OpenAPI, comme pour le reste du framework

## Comment l’utiliser

1. Créez un fichier artifact `*.mcp.ts` (reconnu automatiquement)
2. Déclarez une classe avec `@McpServer()`
3. Ajoutez des méthodes avec `@McpTool()`, `@McpPrompt()`, `@McpResource()` ou `@McpResourceTemplate()`
4. Déclarez les paramètres avec `@McpArg()`
5. Le chemin `path` du serveur devient automatiquement accessible en `POST`

## Exemple

```typescript
import { McpServer, McpTool, McpPrompt, McpResource, McpResourceTemplate, McpArg } from "raiton/framework"

@McpServer({ name: "math", version: "1.0.0", path: "/mcp" })
export class MathServer {
  @McpTool({ name: "add", description: "Additionne deux nombres" })
  add(
    @McpArg("a", "Premier opérande", Number) a: number,
    @McpArg("b", "Second opérande", Number) b: number,
  ) {
    return a + b
  }

  @McpPrompt({ name: "resume", description: "Résume un texte" })
  resume(@McpArg("text", "Le texte à résumer", String) text: string) {
    return `Résume le texte suivant :\n\n${text}`
  }

  @McpResource({ uri: "config://app", name: "Configuration", mimeType: "application/json" })
  config() {
    return { env: "production" }
  }

  @McpResourceTemplate({ uriTemplate: "user://{id}", name: "Utilisateur par id" })
  user({ id }: any) {
    return { id, name: `User-${id}` }
  }
}
```

Aucun enregistrement supplémentaire n’est nécessaire : le scanner détecte `*.mcp.ts`, compile la classe, enregistre le serveur dans le registre MCP et ajoute automatiquement les routes `POST /mcp` et `GET /mcp` sur l’application.

## Points d’extensibilité

### Enregistrement manuel

Vous pouvez aussi compiler et enregistrer un serveur MCP explicitement :

```typescript
import { compileMcp } from "raiton/core"

compileMcp(MathServer)
```

### Plugin MCP

Le plugin `mcpPlugin()` permet un montage explicite sur un chemin personnalisé et d’activer le endpoint `GET` :

```typescript
import { app } from "raiton"

app.register(mcpPlugin({ path: "/mcp", enableGet: true }))
```

> Les routes étant normalement auto-générées par la compilation, le plugin est surtout utile lorsque vous gérez vous-même l’enregistrement ou souhaitez un contrôle fin.

## Protocole

Le endpoint répond au protocole MCP sur JSON-RPC 2.0 :

- `initialize` — négociation de la version et des capacités
- `ping` — test de disponibilité
- `tools/list` / `tools/call`
- `prompts/list` / `prompts/get`
- `resources/list` / `resources/templates/list` / `resources/read`
- `logging/setLevel` / `notifications/initialized`

La version du protocole est vérifiée : une version non supportée renvoie `406`. Les réponses utilisent le header `mcp-session-id`.

## HMR

Les fichiers `*.mcp.ts` bénéficient du **hot reload** : une modification recharge le serveur MCP sans redémarrer le process, exactement comme les contrôleurs et les sockets.

## Transports HTTP et stdio

Le même registre d'outils est servi par :

- **Streamable HTTP** sur le chemin déclaré (`/mcp` par défaut) ;
- **stdio**, pour les clients qui lancent le serveur comme sous-processus :

```bash
raiton mcp serve math --stdio
raiton mcp serve math --http --port 5711          # serveur autonome
raiton mcp serve math --http --token secret       # HTTP protégé
```

Les deux transports passent la même suite de conformité :

```bash
raiton mcp conformance math --json
```

## Schémas et sûreté

```ts
@McpTool({
  name: "refund",
  description: "Rembourse une commande",
  inputSchema: RefundInput,
  outputSchema: RefundOutput,
  scopes: ["payments:write"],
  annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: false},
})
refund(@McpArg("orderId", "Identifiant", String) orderId: string) {
  return this.payments.refund(orderId)
}
```

- `inputSchema` / `outputSchema` sont exposés à `tools/list`.
- Un outil `destructiveHint: true` est **masqué par défaut** ; il faut
  `mcp.exposeDestructive: true` dans `raiton.config.ts` ou
  `@McpServer({exposeDestructive: true})`.
- Les scopes sont vérifiés lorsqu'ils sont fournis (`x-mcp-scopes` en HTTP,
  contexte du transport en stdio).
- Les appels sont audités (identifiant, outil, durée, acteur, résultat) et les
  secrets sont expurgés.
- Une limite de débit par outil peut être configurée
  (`mcp.rateLimitPerMinute`).

## OpenAPI

Les serveurs MCP sont documentés dans le contrat OpenAPI généré, avec une extension `x-mcp` listant outils, prompts et ressources.

## Avantages

- intégration native avec le serveur HTTP existant
- réutilise l’injection de dépendances
- HMR, artifacts et OpenAPI homogènes avec le reste du framework
- transport stdio pour les agents locaux

## Inconvénients

- les notifications serveur `GET` (SSE) restent basiques
- le protocole évolue vite, la liste des versions supportées doit être suivie

---

[← sockets](sockets.md) | [scheduler →](scheduler.md)
