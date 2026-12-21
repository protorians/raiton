import { BuilderHMRDeclarationInterface } from "./builder.ts";

export interface RaitonSignalMapInterface {
    ready?: undefined;
    errors: any;
    "hmr:artifact": BuilderHMRDeclarationInterface;
    "hmr:di": BuilderHMRDeclarationInterface;
    "hmr:controller": BuilderHMRDeclarationInterface;
    "hmr:socket": BuilderHMRDeclarationInterface;
    "hmr:middleware": BuilderHMRDeclarationInterface;
    "hmr:hook": BuilderHMRDeclarationInterface;
    "hmr:plugin": BuilderHMRDeclarationInterface;
    "hmr:mcp": BuilderHMRDeclarationInterface;
    "hmr:scheduler": BuilderHMRDeclarationInterface;
    "hmr:event": BuilderHMRDeclarationInterface;
    "hmr:event-contract": BuilderHMRDeclarationInterface;
    "hmr:module": BuilderHMRDeclarationInterface;
    "hmr:agent": BuilderHMRDeclarationInterface;
    "hmr:kit": BuilderHMRDeclarationInterface;
}
