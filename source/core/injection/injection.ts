import "reflect-metadata";
import type { ConstructorType, ContainerDefinitionInterface } from "../../types/index.ts";
import { LifetimeEnum, TextUtility } from "@protorians/core";
import { Logger } from "@protorians/logger";
import { METADATA_KEYS } from "../../framework/constants/index.ts";
import { Throwable } from "../../framework/exceptions/index.ts";

const camelCase = TextUtility.camelCase;

export class Injection {
    protected static _classes: Map<string, ContainerDefinitionInterface> = new Map();
    protected static _instances: Map<string, Map<any, any>> = new Map();
    protected static _values: Map<string, any> = new Map();
    protected static _resolutionStack: Set<string> = new Set();
    protected static _dependents: Map<string, Set<string>> = new Map();
    protected static _artifactPaths: Map<string, string> = new Map();
    protected static _normalizedNames: Map<string, string> = new Map();
    protected static _parameterMetadata: WeakMap<
        Function,
        {
            parameters: any[];
            designParameters: any[];
        }
    > = new WeakMap();
    protected static _instanceHooks: Set<(instance: any, construct: Function) => void> = new Set();

    static get classes(): Map<string, ContainerDefinitionInterface> {
        return this._classes;
    }

    static defaultScope = Symbol("default");

    static get instances(): Map<string, Map<any, any>> {
        return this._instances;
    }

    static has(name: string): boolean {
        return this._values.has(this.normalizeName(name)) || this._classes.has(this.normalizeName(name));
    }

    /**
     * Register a ready-made value (queue service, bus, harness store) under a
     * stable token. `@Inject()`, `@InjectQueue()` and manual `Injection.get()`
     * then resolve it like any other dependency.
     */
    static setValue(name: string, value: any): typeof this {
        const normalized = this.normalizeName(name);
        this._values.set(normalized, value);
        this._classes.delete(normalized);
        this._instances.delete(normalized);
        return this;
    }

    static getValue<T = any>(name: string): T | undefined {
        return this._values.get(this.normalizeName(name)) as T | undefined;
    }

    static definition(name: string): ContainerDefinitionInterface | undefined {
        return this._classes.get(this.normalizeName(name));
    }

    static hasConstruct(construct: ConstructorType): boolean {
        for (const definition of this._classes.values()) {
            if (definition.construct === construct) return true;
        }
        return false;
    }

    /**
     * Adopt a class that was decorated in another copy of the framework (or in
     * a package whose container is not the host container).
     *
     * Returns:
     * - `adopted` when the class was unknown and registered in this container;
     * - `existing` when the same class is already registered;
     * - `collision` when a different class owns the normalized name;
     * - `unregistered` when the class has no injectable metadata.
     */
    static adopt(construct: ConstructorType): {
        status: "adopted" | "existing" | "collision" | "unregistered";
        name: string;
        existing?: ContainerDefinitionInterface;
    } {
        const metadata: ContainerDefinitionInterface | undefined = Reflect.getMetadata(
            METADATA_KEYS.CONTAINER,
            construct,
        );
        if (!metadata?.name) return { status: "unregistered", name: construct.name };

        const normalized = this.normalizeName(metadata.name);
        const existing = this._classes.get(normalized);
        if (!existing) {
            this.registry(metadata.name, construct, metadata.lifetime, metadata.scope);
            return { status: "adopted", name: metadata.name };
        }
        if (existing.construct === construct) {
            return { status: "existing", name: metadata.name, existing };
        }
        return { status: "collision", name: metadata.name, existing };
    }

    /**
     * Replace a definition owned by the bridge during hot reload. Unlike
     * `adopt()` this is not a collision: the caller has already established
     * ownership of the previous class.
     */
    static replace(name: string, construct: ConstructorType): typeof this {
        const name_ = this.normalizeName(name);
        const definition = this._classes.get(name_);
        this.invalidate(name_);
        if (definition) {
            this._classes.set(name_, { ...definition, construct });
        } else {
            this.registry(name, construct);
        }
        return this;
    }

    static unregister(name: string): typeof this {
        const name_ = this.normalizeName(name);
        if (this._artifactPaths.has(name_)) this._artifactPaths.delete(name_);
        this._instances.delete(name_);
        this._dependents.delete(name_);
        this._classes.delete(name_);
        this._values.delete(name_);
        return this;
    }

    static clear(): void {
        Logger.info("Clearing injection container");
        this._classes.clear();
        this._instances.clear();
        this._values.clear();
        this._dependents.clear();
        this._artifactPaths.clear();
        this._normalizedNames.clear();
        this._resolutionStack.clear();
        this._parameterMetadata = new WeakMap();
        this._instanceHooks.clear();
    }

    /**
     * Register a callback applied to every newly constructed injectable. Used
     * by artifact hooks to patch instance arrow functions without a Proxy.
     */
    static onInstance(hook: (instance: any, construct: Function) => void): typeof this {
        this._instanceHooks.add(hook);
        return this;
    }

    static offInstance(hook: (instance: any, construct: Function) => void): typeof this {
        this._instanceHooks.delete(hook);
        return this;
    }

    protected static applyInstanceHooks(instance: any, construct: Function): void {
        for (const hook of this._instanceHooks) {
            try {
                hook(instance, construct);
            } catch (error: any) {
                Logger.debug("Instance hook failed", error?.message ?? error);
            }
        }
    }

    protected static normalizeName(name: string): string {
        const cached = this._normalizedNames.get(name);
        if (cached) return cached;

        const stableName = camelCase(name);
        const normalized = stableName[0].toLowerCase() + stableName.slice(1);
        this._normalizedNames.set(name, normalized);
        return normalized;
    }

    static registry(
        name: string,
        construct: ConstructorType,
        lifetime: LifetimeEnum = LifetimeEnum.SINGLETON,
        scope?: Symbol,
    ): typeof this {
        if (!construct.name)
            throw new Error("Le constructeur doit avoir un nom valide pour être enregistré dans le conteneur.");

        this._classes.set(this.normalizeName(name), { name, construct, lifetime, scope });
        return this;
    }

    static updateConstruct(name: string, construct: ConstructorType): typeof this {
        const name_ = this.normalizeName(name);
        const definition = this._classes.get(name_);
        if (!definition) {
            throw new Throwable(`Dependency ${name_} not registered`);
        }
        // Invalidate before swapping the constructor so a subsequent HMR
        // resolution can never return an instance of the previous class.
        this.invalidate(name_);
        this._classes.set(name_, { ...definition, construct });
        return this;
    }

    static invalidate(name: string): typeof this {
        const name_ = this.normalizeName(name);
        if (this._instances.has(name_)) {
            const scopeInstances = this._instances.get(name_)!;
            for (const [scope, instance] of scopeInstances) {
                if (typeof instance.onUnmount === "function") {
                    try {
                        instance.onUnmount();
                    } catch {
                        /* noop */
                    }
                }
            }
            this._instances.delete(name_);
        }
        return this;
    }

    static invalidateCascade(name: string): typeof this {
        this.invalidate(name);
        const dependents = this.getDependents(name);
        for (const dep of dependents) {
            this.invalidateCascade(dep);
        }
        return this;
    }

    static getDependents(name: string): string[] {
        return Array.from(this._dependents.get(this.normalizeName(name)) || []);
    }

    static registerArtifactPath(name: string, path: string): typeof this {
        this._artifactPaths.set(this.normalizeName(name), path);
        return this;
    }

    static getArtifactPath(name: string): string | undefined {
        return this._artifactPaths.get(this.normalizeName(name));
    }

    /** Names registered for a given artifact file (used by HMR renames). */
    static getArtifactNames(filename: string): string[] {
        const names: string[] = [];
        for (const [name, path] of this._artifactPaths) {
            if (path === filename) {
                names.push(this._classes.get(name)?.name ?? name);
            }
        }
        return names;
    }

    static resolveArguments(definition: ContainerDefinitionInterface, scope?: any): any[] {
        try {
            let metadata = this._parameterMetadata.get(definition.construct);
            if (!metadata) {
                metadata = {
                    parameters: Reflect.getMetadata(METADATA_KEYS.INJECT_PARAMETERS, definition.construct) || [],
                    designParameters: Reflect.getMetadata("design:paramtypes", definition.construct) || [],
                };
                this._parameterMetadata.set(definition.construct, metadata);
            }
            const { parameters, designParameters } = metadata;
            const effectiveScope = scope || definition.scope || this.defaultScope;

            const maxLen = Math.max(parameters.length, designParameters.length);
            const args = [];

            for (let i = 0; i < maxLen; i++) {
                const param = parameters[i];
                const designParam = designParameters[i];

                if (param && param !== true) {
                    const token = typeof param === "function" ? param.name || param : param;
                    if (typeof token === "string") {
                        this.addDependent(token, definition.name);
                        args.push(this.get(token, effectiveScope));
                        continue;
                    }
                    if (typeof param === "function") {
                        const metadata: ContainerDefinitionInterface = Reflect.getMetadata(
                            METADATA_KEYS.CONTAINER,
                            param,
                        );
                        const token = metadata?.name || param.name;
                        this.addDependent(token, definition.name);
                        args.push(this.get(token, effectiveScope));
                        continue;
                    }
                }

                if (designParam && typeof designParam === "function" && designParam.name) {
                    const metadata: ContainerDefinitionInterface = Reflect.getMetadata(
                        METADATA_KEYS.CONTAINER,
                        designParam,
                    );
                    const token = metadata?.name || designParam.name;
                    this.addDependent(token, definition.name);
                    args.push(this.get(token, effectiveScope));
                    continue;
                }

                args.push(undefined);
            }
            return args;
        } catch (e) {
            Logger.error("Resolve", e);
            return [];
        }
    }

    protected static addDependent(dependencyName: string, dependentName: string) {
        const dep = this.normalizeName(dependencyName);
        if (!this._dependents.has(dep)) {
            this._dependents.set(dep, new Set());
        }
        this._dependents.get(dep)!.add(this.normalizeName(dependentName));
    }

    static get<T>(name: string, scope?: Symbol): T | undefined {
        const name_ = this.normalizeName(name);
        if (this._values.has(name_)) return this._values.get(name_) as T;
        const cls = this._classes.get(name_);
        if (!cls) {
            Logger.trace(`Dependency ${name_} not registered`, name);
            throw new Throwable(`Dependency ${name_} not registered`);
        }

        const effectiveScope = scope || cls.scope || this.defaultScope;
        if (this._resolutionStack.has(name_)) {
            throw new Throwable(`Circular dependency detected: ${[...this._resolutionStack].join(" -> ")} -> ${name}`);
        }

        this._resolutionStack.add(name_);

        try {
            let instance: any;
            if (cls.lifetime === LifetimeEnum.SINGLETON) {
                if (!this._instances.has(name_)) {
                    this._instances.set(name_, new Map());
                }
                const scopeInstances = this._instances.get(name_)!;

                if (!scopeInstances.has(effectiveScope)) {
                    instance = new cls.construct(...this.resolveArguments(cls, effectiveScope));
                    scopeInstances.set(effectiveScope, instance);
                    this.injectProperties(instance, cls, effectiveScope);
                    this.applyInstanceHooks(instance, cls.construct);
                    this.triggerLifecycle(instance);
                }
                return scopeInstances.get(effectiveScope);
            }

            if (cls.lifetime === LifetimeEnum.TRANSIENT) {
                instance = new cls.construct(...this.resolveArguments(cls, effectiveScope));
                this.injectProperties(instance, cls, effectiveScope);
                this.applyInstanceHooks(instance, cls.construct);
                this.triggerLifecycle(instance);
                return instance as any;
            }
        } finally {
            this._resolutionStack.delete(name_);
        }

        return undefined;
    }

    protected static injectProperties(instance: any, definition: ContainerDefinitionInterface, scope?: any): void {
        const properties: Map<string | symbol, any> = Reflect.getMetadata(
            METADATA_KEYS.INJECT_PROPERTIES,
            definition.construct,
        );

        if (properties) {
            for (const [propertyKey, type] of properties) {
                const token = typeof type === "function" ? type.name || type : type;
                if (typeof token === "string") {
                    this.addDependent(token, definition.name);
                    instance[propertyKey] = this.get(token, scope);
                } else if (typeof type === "function") {
                    const metadata: ContainerDefinitionInterface = Reflect.getMetadata(METADATA_KEYS.CONTAINER, type);
                    const token_ = metadata?.name || type.name;
                    this.addDependent(token_, definition.name);
                    instance[propertyKey] = this.get(token_, scope);
                }
            }
        }
    }

    protected static triggerLifecycle(instance: any): void {
        if (typeof instance.onInit === "function") {
            instance.onInit();
        }
        if (typeof instance.onMount === "function") {
            instance.onMount();
        }
    }

    static async shutdown(): Promise<void> {
        for (const scopeInstances of this._instances.values()) {
            for (const instance of scopeInstances.values()) {
                if (typeof instance.onUnmount === "function") {
                    await instance.onUnmount();
                }
            }
        }
        this.clear();
    }

    static resolve<T>(construct: ConstructorType<T>): T {
        const metadata: ContainerDefinitionInterface = Reflect.getMetadata(METADATA_KEYS.CONTAINER, construct);
        const name =
            metadata?.name ||
            ("constructor" in construct ? construct.constructor.name || false : false) ||
            construct.name;

        if (!metadata) {
            if (typeof name === "undefined") Logger.debug("Cannot resolve", name, ":", construct);
            throw new Throwable(`Cannot resolve ${name} as dependency`);
        }

        return this.get(name) as T;
    }
}
