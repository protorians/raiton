import {HookStore} from '../hooks.ts'
import {MiddlewarePipeline} from '../middleware/index.ts'
import {Route, Router} from '../router/index.ts'
import {HttpMethod} from "../../framework/enums/index.ts";
import {resolvePlugin} from "./metadata.ts";

export class PluginScope {
    public hooks: HookStore
    public middleware: MiddlewarePipeline
    public router: Router
    private parent?: PluginScope

    constructor(parent?: PluginScope) {
        this.parent = parent
        this.hooks = parent ? parent.hooks : new HookStore()
        this.middleware = parent
            ? parent.middleware
            : new MiddlewarePipeline()
        this.router = parent ? parent.router : new Router()
    }

    addHook(name: any, fn: any, options?: any): this {
        this.hooks.add(name, fn, options)
        return this;
    }

    use(mw: any): any {
        const plugin = resolvePlugin(mw)
        if (plugin) {
            plugin.setup(this)
            return this
        }

        this.middleware.use(mw)
        return this;
    }

    route(
        method: any,
        path: string,
        handler: any,
        version?: string
    ): Route {
        return this.router.add(method, path, handler, version)
    }

    get(path: string, handler: any, version?: string): Route {
        return this.route(HttpMethod.GET, path, handler, version)
    }

    register(plugin: any): this {
        const resolved = resolvePlugin(plugin)
        if (resolved && resolved.setup.length === 1) {
            resolved.setup(this)
            return this
        }
        const child = new PluginScope(this)
        if (resolved) resolved.setup(child)
        else plugin.setup(child)
        return this
    }
}