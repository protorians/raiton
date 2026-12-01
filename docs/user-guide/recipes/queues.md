# Recette — Files de jobs Bull/BullMQ

Les files sont opt-in. Sans `bull.enabled`, aucun client Redis, aucun worker et
aucune connexion ne sont créés. En développement, un backend mémoire implémente
le même contrat que BullMQ.

## Activer BullMQ

```ts
// raiton.config.ts
export default {
  bull: {
    enabled: true,
    connection: {urlEnv: "REDIS_URL"},
    prefix: "raiton:jobs",
    defaultJobOptions: {attempts: 3, backoff: {type: "exponential", delay: 1000}},
    queues: {
      emails: {concurrency: 5, rateLimit: {max: 100, duration: 60000}},
      reports: {concurrency: 1},
    },
    health: {enabled: true},
  },
}
```

Sans `connection`, le backend mémoire est utilisé : les tests et le
développement ne nécessitent pas Redis.

## Déclarer un processor

```ts
import {Processor, Process, OnWorkerEvent, InjectQueue} from "raiton/queues"
import type {JobInterface} from "raiton/types"

@Processor("emails")
export class EmailProcessor {
  constructor(private readonly mailer: MailService) {}

  @Process("send-welcome")
  async welcome(job: JobInterface<{userId: string}>) {
    await this.mailer.welcome(job.data.userId)
  }

  @OnWorkerEvent("failed")
  failed(job: JobInterface, error: Error) {
    logger.warn(`job ${job.id} failed`, error.message)
  }
}
```

## Enfiler un job

```ts
@Injectable()
export class SignupService {
  constructor(@InjectQueue("emails") private readonly emails: QueueService) {}

  async signup(input: CreateUser) {
    const user = await this.users.create(input)
    await this.emails.add("send-welcome", {userId: user.id}, {
      jobId: `welcome:${user.id}`,
      attempts: 3,
    })
    return user
  }
}
```

La charge est validée et bornée (`maxPayloadBytes`) avant sérialisation.

## Exploitation

```bash
raiton queue list --json
raiton queue counts emails --json
raiton queue inspect emails --status failed --json
raiton queue retry emails <id> --json
raiton queue remove emails <id> --yes --json
raiton queue pause emails --json
raiton queue drain emails --yes --json
raiton queue work --json
```

Toute commande destructive exige `--yes`. Les codes de sortie restent stables
(0 succès, 1 usage, 2 prérequis, 4 diagnostic).

## Santé et Bull Board

`health.enabled` alimente la readiness via les compteurs Redis/workers.
`bull.board.enabled` monte un tableau de bord opt-in, protégé par une stratégie
d'authentification, jamais monté en production par défaut :

```ts
bull: {
  enabled: true,
  board: {enabled: true, path: "/queues", strategy: "jwt", roles: ["admin"]},
}
```

Le manifeste expose files, processors, jobs et options sans secret, et le HMR
arrête l'ancien worker avant d'enregistrer le nouveau (aucun worker fantôme).
