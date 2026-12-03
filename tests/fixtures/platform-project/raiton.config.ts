export default {
    rootDir: "./source",
    version: "0.1.0",
    port: 5801,
    prefix: "/api",
    modules: {
        enabled: true,
        strict: true,
    },
    agents: {
        enabled: true,
        maxSteps: 4,
    },
    vault: {
        enabled: true,
        provider: "local",
    },
};
