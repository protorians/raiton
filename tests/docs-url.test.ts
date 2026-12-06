import {describe, expect, it} from "bun:test";
import {DOCS_BASE_URL, docsUrl} from "../source/docs.ts";
import {errorDocsUrl} from "../source/framework/errors/catalog.ts";
import {docsUrl as contractDocsUrl} from "../source/contracts/errors.ts";
import {CliError} from "../source/bin/cli-output.ts";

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

    it("est partagée par le catalogue d'erreurs, les contrats et le CLI", () => {
        expect(errorDocsUrl("user-guide/hooks.md")).toBe(`${DOCS_BASE_URL}/hooks/`);
        expect(contractDocsUrl("user-guide/recipes/contracts.md")).toBe(`${DOCS_BASE_URL}/contracts/`);
        expect(new CliError("boom").docsUrl).toBe(`${DOCS_BASE_URL}/cli/`);
    });
});
