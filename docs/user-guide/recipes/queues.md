# Recipe — Bull/BullMQ job queues

Queues are opt-in. Without `bull.enabled`, no Redis client, no worker and
no connection are created. In development, an in-memory backend implements
the same contract as BullMQ.

## Enable BullMQ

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

Without `connection`, the in-memory backend is used: tests and
development do not require Redis.

## Declare a processor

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

## Enqueue a job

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

The payload is validated and bounded (`maxPayloadBytes`) before serialization.

## Operations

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

Any destructive command requires `--yes`. Exit codes remain stable
(0 success, 1 usage, 2 prerequisite, 4 diagnostic).

## Health and Bull Board

`health.enabled` feeds readiness via the Redis/worker counters.
`bull.board.enabled` mounts an opt-in dashboard, protected by an authentication
strategy, never mounted in production by default:

```ts
bull: {
  enabled: true,
  board: {enabled: true, path: "/queues", strategy: "jwt", roles: ["admin"]},
}
```

The manifest exposes queues, processors, jobs and options without secrets, and HMR
stops the old worker before registering the new one (no ghost worker).
