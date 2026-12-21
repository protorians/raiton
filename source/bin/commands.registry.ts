import AgentCommand from "../commands/agent.command.ts";
import ArtifactCommand from "../commands/artifact.command.ts";
import AuthCommand from "../commands/auth.command.ts";
import BuildCommand from "../commands/build.command.ts";
import CheckCommand from "../commands/check.command.ts";
import CallCommand from "../commands/call.command.ts";
import ClientCommand from "../commands/client.command.ts";
import ContractCommand from "../commands/contract.command.ts";
import CqrsCommand from "../commands/cqrs.command.ts";
import DevelopCommand from "../commands/develop.command.ts";
import DocsCommand from "../commands/docs.command.ts";
import DoctorCommand from "../commands/doctor.command.ts";
import EventsCommand from "../commands/events.command.ts";
import ExplainCommand from "../commands/explain.command.ts";
import GenerateCommand from "../commands/generate.command.ts";
import GraphQLCommand from "../commands/graphql.command.ts";
import HooksCommand from "../commands/hooks.command.ts";
import InspectCommand from "../commands/inspect.command.ts";
import KitCommand from "../commands/kit.command.ts";
import McpCommand from "../commands/mcp.command.ts";
import ModuleCommand from "../commands/module.command.ts";
import NewCommand from "../commands/new.command.ts";
import OpenApiCommand from "../commands/openapi.command.ts";
import PqcCommand from "../commands/pqc.command.ts";
import QueueCommand from "../commands/queue.command.ts";
import RequestsCommand from "../commands/requests.command.ts";
import RoutesCommand from "../commands/routes.command.ts";
import StartCommand from "../commands/start.command.ts";
import UpdateCommand from "../commands/update.command.ts";
import VaultCommand from "../commands/vault.command.ts";
import VerifyCommand from "../commands/verify.command.ts";
import WhyCommand from "../commands/why.command.ts";
import type { Command } from "commander";
import type { RaitonCommand } from "../core/index.ts";

export type RaitonCommandConstructor = new (cli: Command, workdir: string, appdir: string) => RaitonCommand;

export const RaitonCommandsRegistry: RaitonCommandConstructor[] = [
    NewCommand,
    GenerateCommand,
    ArtifactCommand,
    RoutesCommand,
    InspectCommand,
    ModuleCommand,
    AgentCommand,
    VaultCommand,
    PqcCommand,
    KitCommand,
    WhyCommand,
    CallCommand,
    RequestsCommand,
    EventsCommand,
    AuthCommand,
    GraphQLCommand,
    HooksCommand,
    QueueCommand,
    CqrsCommand,
    ExplainCommand,
    VerifyCommand,
    DoctorCommand,
    UpdateCommand,
    OpenApiCommand,
    ClientCommand,
    ContractCommand,
    McpCommand,
    DocsCommand,
    BuildCommand,
    CheckCommand,
    DevelopCommand,
    StartCommand,
];
