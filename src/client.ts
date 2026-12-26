import * as vscode from 'vscode';
import { 
    LanguageClient,
    ServerOptions,
    LanguageClientOptions,
} from "vscode-languageclient/node";

import { log } from './logger';

import * as Notifications from "./notifications";
import { reopenFile } from "./utils";
import { ZedScriptsInterface, State } from "./interface";
import { WorkspaceType } from "./stubs";

export class ZedClient {
    context: vscode.ExtensionContext;
    zedInterface: ZedScriptsInterface;
    clientOptions: LanguageClientOptions;
    serverOptions: ServerOptions;
    protected client: LanguageClient | null = null;
    private startPromise: Promise<void> | undefined;
    private restartPromise: Promise<void> | undefined;
    private shuttingDown = false;

    constructor(
        context: vscode.ExtensionContext,
        zedInterface: ZedScriptsInterface,
        clientOptions: LanguageClientOptions, 
        serverOptions: ServerOptions,
    ) {
        this.context = context;
        this.zedInterface = zedInterface;
        this.serverOptions = serverOptions;
        this.clientOptions = clientOptions;
        this.registerCommands();
    }

    registerNotifications(client: LanguageClient) {
        const zedInterface = this.zedInterface;
        client.onNotification(Notifications.ZedNotification.SET_ZEDSCRIPTS, 
            (params: Notifications.SET_ZEDSCRIPTS_PARAMS) => {
                const uri = params.uri;
                const file = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === uri);
                if (file) {
                    reopenFile(file);
                }
            }
        );

        client.onNotification(Notifications.ZedNotification.SET_PROGRESS, 
            (params: Notifications.SET_PROGRESS_PARAMS) => {
                log(`Progress updated: ${params.progress.toPrecision(3)}`);
                zedInterface.setProgress(params.progress);
                zedInterface.updateStatusBar();
            }
        );
        client.onNotification(Notifications.ZedNotification.SET_WORKSPACE_COUNT, 
            (params: Notifications.SET_WORKSPACE_COUNT_PARAMS) => {
                log(`Workspace count updated: ${params.count}`);
                zedInterface.setWorkspaceCount(params.count);
                zedInterface.updateStatusBar();
            }
        );
        client.onNotification(Notifications.ZedNotification.SET_LIBRARIES_COUNT, 
            (params: Notifications.SET_LIBRARIES_COUNT_PARAMS) => {
                log(`Libraries count updated: ${params.count}`);
                zedInterface.setLibrariesCount(params.count);
                zedInterface.updateStatusBar();
            }
        );

        client.onNotification(Notifications.ZedNotification.LOADING_DOCUMENTS, 
            (params: Notifications.LOADING_DOCUMENTS_PARAMS) => {
                log(`Loading documents: ${JSON.stringify(params)}`);
                const uri = vscode.Uri.parse(params.uri);
                const index = params.index;
                const workspaceType = params.workspace_type;
                const fileCount = params.file_count;
                switch (workspaceType) {
                    case WorkspaceType.PROJECT:
                        zedInterface.setUri(uri);
                        zedInterface.setWorkspaceIndex(index);
                        if (fileCount) {
                            zedInterface.setWorkspaceFileCount(fileCount);
                        }
                        zedInterface.setState(State.LOADING_WORKSPACES);
                        break;
                    case WorkspaceType.LIBRARY:
                        zedInterface.setUri(uri);
                        zedInterface.setLibrariesIndex(index);
                        if (fileCount) {
                            zedInterface.setLibrariesFileCount(fileCount);
                        }
                        zedInterface.setState(State.LOADING_LIBRARIES);
                        break;
                }
            }
        );
        client.onNotification(Notifications.ZedNotification.LOADING_DOCUMENTS_DONE, () => {
            log(`ZedServer loading documents done`);
            zedInterface.setState(State.RUNNING);
        });

        client.onNotification(Notifications.ZedNotification.RELOADING_DIAGNOSTICS, 
            (params: Notifications.RELOADING_DIAGNOSTICS_PARAMS) => {
                log(`Reloading diagnostics: ${JSON.stringify(params)}`);
                // const uri = vscode.Uri.parse(params.uri);
                // const index = params.index;
                // const workspaceType = params.workspace_type;
                // const fileCount = params.file_count;
                zedInterface.setState(State.RELOADING_DIAGNOSTICS);
            }
        );
    }

    registerCommands() {
        this.context.subscriptions.push(
            vscode.commands.registerCommand("zedserver.restart", async () => {
                try {
                    await this.restart();
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    log(`Failed to restart ZedServer: ${message}`, "error");
                    void vscode.window.showErrorMessage(`Failed to restart ZedServer: ${message}`);
                    throw error;
                }
            })
        );
    }

    async start() {
        this.client = new LanguageClient(
            "zedserver",
            "ZedServer",
            this.serverOptions,
            this.clientOptions
        );
        this.registerNotifications(this.client);

        // reset interface
        this.zedInterface.resetInterface();

        const startPromise = this.client.start();
        this.startPromise = startPromise;
        try {
            await startPromise;
        } catch (error) {
            this.zedInterface.setState(State.STOPPED);
            throw error;
        } finally {
            if (this.startPromise === startPromise) {
                this.startPromise = undefined;
            }
        }
    }

    async stop() {
        if (this.startPromise) {
            await this.startPromise;
        }
        if (this.client) {
            await this.client.stop();
            this.client = null;
        } else {
            log("Trying to stop LSP when client is not running.", "warn");
        }
    }

    restart(): Promise<void> {
        if (this.shuttingDown) {
            return Promise.reject(new Error("ZedServer is shutting down."));
        }
        if (this.restartPromise) {
            return this.restartPromise;
        }

        this.zedInterface.setState(State.RESTARTING);
        const restartPromise = (async () => {
            try {
                await this.stop();
                await this.start();
            } catch (error) {
                this.zedInterface.setState(State.STOPPED);
                throw error;
            }
        })();
        this.restartPromise = restartPromise;
        void restartPromise.then(
            () => { this.restartPromise = undefined; },
            () => { this.restartPromise = undefined; }
        );
        return restartPromise;
    }

    async shutdown() {
        this.shuttingDown = true;
        try {
            await this.restartPromise;
        } finally {
            await this.stop();
        }
    }
}