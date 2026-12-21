import { describe, expect, it } from "bun:test";
import { DOCS_BASE_URL, docsUrl } from "../source/docs.ts";
import { errorDocsUrl } from "../source/framework/errors/catalog.ts";
import { docsUrl as contractDocsUrl } from "../source/contracts/errors.ts";
import { CliError } from "../source/bin/cli-output.ts";

describe("documentation URLs", () => {
    it("pointe vers la documentation publiée, jamais vers GitHub", () => {
        expect(DOCS_BASE_URL).toBe("https://protorians.github.io/raiton.docs/en/docs/6.x");
        expect(docsUrl("user-guide/cli.md")).toBe(`${DOCS_BASE_URL}/cli/`);
        expect(docsUrl("user-guide/responses.md")).toBe(`${DOCS_BASE_URL}/responses/`);
        expect(docsUrl("user-guide/recipes/contracts.md")).toBe(`${DOCS_BASE_URL}/contracts/`);
        expect(docsUrl("user-guide/getting-started.md")).toBe(`${DOCS_BASE_URL}/quickstart/`);
        expect(docsUrl("user-guide/config.md")).toBe(`${DOCS_BASE_URL}/configuration/`);
        expect(docsUrl("user-guide/health-check.md")).toBe(`${DOCS_BASE_URL}/health-checks/`);
        expect(docsUrl("user-guide/api/routes.md")).toBe(`${DOCS_BASE_URL}/routing/`);
        expect(docsUrl("user-guide/events/README.md")).toBe(`${DOCS_BASE_URL}/events/`);
        expect(docsUrl("user-guide/README.md")).toBe(`${DOCS_BASE_URL}/`);
        expect(docsUrl("user-guide/cli.md")).not.toContain("github.com");
    });

    it("résout chaque guide local vers une page publiée", () => {
        expect(docsUrl("user-guide/api/example.md")).toBe(`${DOCS_BASE_URL}/examples/`);
        expect(docsUrl("user-guide/api/responses.md")).toBe(`${DOCS_BASE_URL}/responses/`);
        expect(docsUrl("user-guide/body-parser.md")).toBe(`${DOCS_BASE_URL}/plugins/`);
        expect(docsUrl("user-guide/csrf.md")).toBe(`${DOCS_BASE_URL}/security/`);
        expect(docsUrl("user-guide/runtime.md")).toBe(`${DOCS_BASE_URL}/runtimes/`);
        expect(docsUrl("user-guide/openapi/plugin.md")).toBe(`${DOCS_BASE_URL}/openapi/`);
        expect(docsUrl("user-guide/recipes/doctor.md")).toBe(`${DOCS_BASE_URL}/cli-inspect/`);
        expect(docsUrl("user-guide/recipes/generate.md")).toBe(`${DOCS_BASE_URL}/cli-generate/`);
        expect(docsUrl("user-guide/recipes/manifest.md")).toBe(`${DOCS_BASE_URL}/manifest/`);
        expect(docsUrl("user-guide/recipes/mcp-stdio.md")).toBe(`${DOCS_BASE_URL}/mcp-guide/`);
        expect(docsUrl("user-guide/recipes/new-project.md")).toBe(`${DOCS_BASE_URL}/cli-new/`);
        expect(docsUrl("user-guide/recipes/observability.md")).toBe(`${DOCS_BASE_URL}/observability/`);
        expect(docsUrl("user-guide/decorators/api-body.md")).toBe(`${DOCS_BASE_URL}/openapi/`);
        expect(docsUrl("user-guide/decorators/cache.md")).toBe(`${DOCS_BASE_URL}/cache/`);
        expect(docsUrl("user-guide/decorators/guard.md")).toBe(`${DOCS_BASE_URL}/middleware/`);
        expect(docsUrl("user-guide/decorators/health-check.md")).toBe(`${DOCS_BASE_URL}/health-checks/`);
        expect(docsUrl("user-guide/decorators/injection.md")).toBe(`${DOCS_BASE_URL}/injection/`);
        expect(docsUrl("user-guide/decorators/mcp.md")).toBe(`${DOCS_BASE_URL}/mcp/`);
        expect(docsUrl("user-guide/decorators/middleware.md")).toBe(`${DOCS_BASE_URL}/middleware/`);
        expect(docsUrl("user-guide/decorators/parameters.md")).toBe(`${DOCS_BASE_URL}/parameters/`);
        expect(docsUrl("user-guide/decorators/plugin.md")).toBe(`${DOCS_BASE_URL}/plugins/`);
        expect(docsUrl("user-guide/decorators/route-interaction.md")).toBe(`${DOCS_BASE_URL}/routing/`);
        expect(docsUrl("user-guide/decorators/scheduler.md")).toBe(`${DOCS_BASE_URL}/scheduler/`);
        expect(docsUrl("user-guide/decorators/socket.md")).toBe(`${DOCS_BASE_URL}/sockets/`);
    });

    it("est partagée par le catalogue d'erreurs, les contrats et le CLI", () => {
        expect(errorDocsUrl("user-guide/hooks.md")).toBe(`${DOCS_BASE_URL}/hooks/`);
        expect(contractDocsUrl("user-guide/recipes/contracts.md")).toBe(`${DOCS_BASE_URL}/contracts/`);
        expect(new CliError("boom").docsUrl).toBe(`${DOCS_BASE_URL}/cli/`);
    });
});
