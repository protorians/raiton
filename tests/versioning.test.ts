import "reflect-metadata";
import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {Application} from "../source/core/application.ts";
import {RaitonConfig} from "../source/core/config/config.ts";
import {compileController} from "../source/core/controller/compiler.ts";
import {Controllable} from "../source/framework/decorators/controllable.decorator.ts";
import {Get, Post} from "../source/framework/decorators/routable.decorator.ts";
import {Param} from "../source/framework/decorators/parametrable.decorator.ts";
import {Version, VersionRedirect} from "../source/framework/decorators/version.decorator.ts";
import {VERSION_NEUTRAL} from "../source/framework/constants/versioning.constant.ts";
import {generateOpenApiSpec} from "../source/framework/utilities/openapi.utils.ts";
import {CacheManager} from "../source/framework/cache/cache.ts";

class MockReply {
    statusCode = 200;
    headers = new Headers();
    body: any;
    contentType = "";

    status(code: number) {
        this.statusCode = code;
    }

    header(name: string, value: string) {
        this.headers.set(name, value);
    }

    send(body: any) {
        this.body = body;
    }

    text(text: string) {
        this.body = text;
    }

    json(json: any) {
        this.body = json;
    }

    type(type: string) {
        this.contentType = type;
    }
}

function request(method: string, url: string, body?: any) {
    return {
        reply: new MockReply(),
        input: {method, url, headers: new Headers(), body},
    };
}

function routesOf(app: Application) {
    return (app as any).root.router.getRoutes();
}

function directRouteKeys(app: Application) {
    return routesOf(app)
        .filter(route => !(route.handler as any)?._raitonRedirect)
        .map(route => `${route.method} ${route.fullPath}`);
}

function redirectsOf(app: Application) {
    const output: Record<string, string> = {};
    for (const route of routesOf(app)) {
        const redirect = (route.handler as any)?._raitonRedirect;
        if (redirect) output[`${route.method} ${route.fullPath}`] = redirect.location;
    }
    return output;
}

beforeEach(() => {
    RaitonConfig.reset();
    CacheManager.clear();
});

afterEach(() => {
    RaitonConfig.reset();
    CacheManager.clear();
});

describe("versionnement des contrôleurs et des routes", () => {
    it("expose la version du contrôleur et le chemin neutre par défaut", () => {
        @Controllable("/catalog", "v1")
        class CatalogController {
            @Get("/")
            list() {
                return []
            }

            @Get("/:id")
            show() {
                return {id: 1}
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /v1/catalog",
            "GET /catalog",
            "GET /v1/catalog/:id",
            "GET /catalog/:id",
        ]);
        expect(redirectsOf(app)).toEqual({});
    });

    it("accepte un objet d'options sur @Controllable", () => {
        @Controllable({prefix: "/catalog", version: ["v1", "v2"]})
        class CatalogController {
            @Post("/")
            create() {
                return {ok: true}
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual([
            "POST /v1/catalog",
            "POST /v2/catalog",
            "POST /catalog",
        ]);
    });

    it("applique @Version sur la classe, quel que soit l'ordre des décorateurs", () => {
        @Version("v1")
        @Controllable("/before")
        class BeforeController {
            @Get("/")
            index() {
                return "before"
            }
        }

        @Controllable("/after")
        @Version("v1")
        class AfterController {
            @Get("/")
            index() {
                return "after"
            }
        }

        const app = new Application({port: 5711});
        compileController(BeforeController, app);
        compileController(AfterController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /v1/before",
            "GET /before",
            "GET /v1/after",
            "GET /after",
        ]);
    });

    it("fait primer la version de méthode et redirige v1 vers le chemin neutre", () => {
        @Controllable("/catalog", "v1")
        class CatalogController {
            @Version("v2")
            @Get("/")
            listV2() {
                return "v2"
            }

            @Get("/legacy")
            listV1() {
                return "v1"
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /v2/catalog",
            "GET /catalog",
            "GET /v1/catalog/legacy",
            "GET /catalog/legacy",
        ]);
        expect(redirectsOf(app)).toEqual({
            "GET /v1/catalog": "/catalog",
        });
    });

    it("accepte une version passée au décorateur de route", () => {
        @Controllable("/catalog", "v1")
        class CatalogController {
            @Get("/", {version: "v2"})
            listObject() {
                return "object"
            }

            @Post("/", "v3")
            createString() {
                return "string"
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /v2/catalog",
            "GET /catalog",
            "POST /v3/catalog",
            "POST /catalog",
        ]);
        expect(redirectsOf(app)).toEqual({
            "GET /v1/catalog": "/catalog",
            "POST /v1/catalog": "/catalog",
        });
    });

    it("fait primer @Version sur l'option du décorateur de route, dans les deux ordres", () => {
        @Controllable("/catalog", "v1")
        class CatalogController {
            @Version("v2")
            @Get("/above", {version: "v3"})
            above() {
                return "above"
            }

            @Get("/below", {version: "v3"})
            @Version("v2")
            below() {
                return "below"
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /v2/catalog/above",
            "GET /catalog/above",
            "GET /v2/catalog/below",
            "GET /catalog/below",
        ]);
        expect(redirectsOf(app)).toEqual({
            "GET /v1/catalog/above": "/catalog/above",
            "GET /v1/catalog/below": "/catalog/below",
        });
    });

    it("expose v2, v3, le chemin neutre et v1 en redirection", () => {
        @Version("v2", "v3")
        @Controllable("/users")
        class UsersController {
            @Get("/me")
            me() {
                return {ok: true}
            }
        }

        const app = new Application({port: 5711});
        compileController(UsersController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /v2/users/me",
            "GET /v3/users/me",
            "GET /users/me",
        ]);
        expect(redirectsOf(app)).toEqual({
            "GET /v1/users/me": "/users/me",
        });
    });

    it("normalise les versions et supprime les doublons", () => {
        @Controllable("/catalog", ["/v1/", "v1", "v2"])
        class CatalogController {
            @Get("/")
            list() {
                return []
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /v1/catalog",
            "GET /v2/catalog",
            "GET /catalog",
        ]);
        expect(redirectsOf(app)).toEqual({});
    });

    it("laisse les routes sans version inchangées", () => {
        @Controllable("/catalog")
        class CatalogController {
            @Get("/")
            list() {
                return []
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual(["GET /catalog"]);
        expect(routesOf(app)[0].version).toBeUndefined();
        expect(redirectsOf(app)).toEqual({});
    });

    it("désactive le chemin neutre avec neutral: false", () => {
        @Controllable({prefix: "/catalog", version: "v2", neutral: false})
        class CatalogController {
            @Get("/")
            list() {
                return []
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual(["GET /v2/catalog"]);
        expect(redirectsOf(app)).toEqual({});
    });

    it("désactive la redirection v1 avec legacyRedirect: false", () => {
        @Version("v2", {legacyRedirect: false})
        @Controllable("/catalog")
        class CatalogController {
            @Get("/")
            list() {
                return []
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /v2/catalog",
            "GET /catalog",
        ]);
        expect(redirectsOf(app)).toEqual({});
    });

    it("accepte VERSION_NEUTRAL explicitement", () => {
        @Version(VERSION_NEUTRAL)
        @Controllable("/catalog")
        class CatalogController {
            @Get("/")
            list() {
                return []
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual(["GET /catalog"]);
        expect(redirectsOf(app)).toEqual({});
    });

    it("permet de surcharger la redirection v1 avec @VersionRedirect", () => {
        @Version("v2")
        @VersionRedirect("v1", "v2")
        @Controllable("/catalog")
        class CatalogController {
            @Get("/")
            list() {
                return []
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /v2/catalog",
            "GET /catalog",
        ]);
        expect(redirectsOf(app)).toEqual({
            "GET /v1/catalog": "/v2/catalog",
        });
    });

    it("permet de déclarer une redirection personnalisée sur une méthode", () => {
        @Controllable("/catalog")
        class CatalogController {
            @Version("v3")
            @VersionRedirect("v2", "v3")
            @Get("/")
            list() {
                return []
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /v3/catalog",
            "GET /catalog",
        ]);
        expect(redirectsOf(app)).toEqual({
            "GET /v1/catalog": "/catalog",
            "GET /v2/catalog": "/v3/catalog",
        });
    });

    it("sert réellement les routes versionnées et neutres", async () => {
        @Controllable("/catalog", "v2")
        class CatalogController {
            @Get("/:id")
            show(@Param("id") id: string) {
                return {id}
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        const versioned = request("GET", "/v2/catalog/42");
        await app.handle(versioned.input, versioned.reply);
        expect(versioned.reply.statusCode).toBe(200);
        expect(versioned.reply.body).toEqual({id: "42"});

        const neutral = request("GET", "/catalog/42");
        await app.handle(neutral.input, neutral.reply);
        expect(neutral.reply.statusCode).toBe(200);
        expect(neutral.reply.body).toEqual({id: "42"});
    });

    it("redirige v1 vers le chemin neutre en conservant la query", async () => {
        @Version("v2", "v3")
        @Controllable("/users")
        class UsersController {
            @Get("/me")
            me() {
                return {ok: true}
            }
        }

        const app = new Application({port: 5711});
        compileController(UsersController, app);

        const redirected = request("GET", "/v1/users/me?expand=team");
        await app.handle(redirected.input, redirected.reply);

        expect(redirected.reply.statusCode).toBe(308);
        expect(redirected.reply.headers.get("Location")).toBe("/users/me?expand=team");
    });

    it("inclut le préfixe applicatif dans la redirection", async () => {
        @Version("v2", "v3")
        @Controllable("/users")
        class UsersController {
            @Get("/me")
            me() {
                return {ok: true}
            }
        }

        const app = new Application({port: 5711, prefix: "/api"});
        compileController(UsersController, app);

        const redirected = request("GET", "/api/v1/users/me");
        await app.handle(redirected.input, redirected.reply);

        expect(redirected.reply.statusCode).toBe(308);
        expect(redirected.reply.headers.get("Location")).toBe("/api/users/me");
    });

    it("permet de conserver un contrôleur legacy avec neutral: false", () => {
        @Controllable("/catalog")
        class LegacyCatalogController {
            @Get("/")
            legacy() {
                return "legacy"
            }
        }

        @Controllable({prefix: "/catalog", version: "v2", neutral: false})
        class V2CatalogController {
            @Get("/")
            v2() {
                return "v2"
            }
        }

        const app = new Application({port: 5711});
        compileController(LegacyCatalogController, app);
        compileController(V2CatalogController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /catalog",
            "GET /v2/catalog",
        ]);
        expect(redirectsOf(app)).toEqual({});
    });

    it("ne duplique pas les routes versionnées lors d'une recompilation", () => {
        @Version("v2", "v3")
        @Controllable("/catalog")
        class CatalogController {
            @Get("/")
            list() {
                return []
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);
        compileController(CatalogController, app);
        compileController(CatalogController, app);

        expect(directRouteKeys(app)).toEqual([
            "GET /v2/catalog",
            "GET /v3/catalog",
            "GET /catalog",
        ]);
        expect(redirectsOf(app)).toEqual({
            "GET /v1/catalog": "/catalog",
        });
    });

    it("publie les chemins versionnés et neutres dans la spécification OpenAPI", async () => {
        @Controllable("/catalog", "v2")
        class CatalogController {
            @Get("/:id")
            show() {
                return {id: 1}
            }
        }

        const app = new Application({port: 5711});
        compileController(CatalogController, app);

        const spec = await generateOpenApiSpec((app as any).root, {title: "Test", version: "1.0.0"});
        expect(Object.keys(spec.paths)).toContain("/v2/catalog/:id");
        expect(Object.keys(spec.paths)).toContain("/catalog/:id");
        expect(Object.keys(spec.paths)).not.toContain("/v1/catalog/:id");
    });
});
