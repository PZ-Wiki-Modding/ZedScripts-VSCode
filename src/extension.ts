import * as vscode from 'vscode';
import { 
    LanguageClient, 
    TransportKind,
    ServerOptions,
    LanguageClientOptions,
} from "vscode-languageclient/node";

import { log, log_debug } from './logger';
import { 
    LANG_ZEDSCRIPTS, 
    globalConfigDir, 
    CONFIGURATION_FILE_NAME,
} from "./project";
import { reopenFile } from "./utils";
import * as Notifications from "./notifications";
import { ensureLSPBinary } from "./lsp";
import { ZedScriptsInterface, State } from "./interface";
import { WorkspaceType } from "./stubs";
import { getLSPVersion } from "./configs";

export let ZSI: ZedScriptsInterface;

export async function activate(context: vscode.ExtensionContext) {
    const useSource = process.env.ZEDSCRIPTS_USE_SOURCE === "1";
    const useBuildMode = process.env.ZEDSCRIPTS_LOCAL_MODE === "1";

    // register interface (bottom status bar)
    ZSI = new ZedScriptsInterface(context);
    ZSI.updateStatusBar();
    context.subscriptions.push(ZSI.statusBar);

    if (useSource) {
        log_debug("Running with Python source files.");
    } else if (useBuildMode) {
        log_debug("Running with local dist folder.");
    } else {
        log_debug("Running with GitHub release LSP binary.");
    }

    let serverOptions: ServerOptions;

    if (useSource) {
        // setup venv source path
        // see README for more information
        const pythonPath = process.platform === "win32" 
            ? ".venv/Scripts/python.exe" 
            : ".venv/bin/python";

        // retrieve source folder from global env var ZEDSCRIPTS_LSP_SRC
        const sourceFolder = process.env.ZEDSCRIPTS_LSP_SRC;
        if (!sourceFolder) {
            throw new Error("ZEDSCRIPTS_LSP_SRC environment variable is not set.");
        }

        // in debug mode, run the server from source 
        // via the venv's interpreter so debugpy can attach to it
        serverOptions = {
            command: context.asAbsolutePath(pythonPath),
            args: ["-m", "ZedScripts", "start"],
            transport: TransportKind.stdio,
            options: {
                cwd: sourceFolder,
                env: {...process.env},
            },
        };
    } else if (useBuildMode) {
        // use locally built dist folder (for development)
        const executableName = process.platform === "win32" 
            ? "ZedScripts.exe" 
            : "ZedScripts";

            // retrieve source folder from global env var ZEDSCRIPTS_LSP_SRC
        const sourceFolder = process.env.ZEDSCRIPTS_LSP_SRC;
        if (!sourceFolder) {
            throw new Error("ZEDSCRIPTS_LSP_SRC environment variable is not set.");
        }

        serverOptions = {
            command: `${sourceFolder}/../dist/${executableName}`,
            args: ["start"],
            transport: TransportKind.stdio,
            options: {
                env: {...process.env},
            }
        };
    } else {
        // download or use cached LSP binary from GitHub releases
        const binaryPath = await ensureLSPBinary(context, getLSPVersion());
        
        serverOptions = {
            command: binaryPath,
            transport: TransportKind.stdio,
            options: {
                env: {...process.env},
            }
        };
    }
    
    // global config file watcher
    const globalConfigWatcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(globalConfigDir), 
        CONFIGURATION_FILE_NAME)
    );
    context.subscriptions.push(globalConfigWatcher);

    // client options to pass to the LSP
    const clientOptions: LanguageClientOptions = {
        // initializationOptions: getInitializationOptions(),
        documentSelector: [
            { 
                scheme: "file", 
                language: "plaintext" 
            },
            {
                scheme: "file",
                language: LANG_ZEDSCRIPTS
            },

            // config files
            {  // workspace-relative config
                scheme: "file",
                pattern: "**/.zedscripts.json"
            },
        ],
        synchronize: { fileEvents: globalConfigWatcher },
        markdown: {
            // isTrusted: true,
            supportHtml: true,
        },
    };

    // register the client/server communication
    const client = new LanguageClient(
        "zedserver",
        "ZedServer",
        serverOptions,
        clientOptions,
    );
    registerNotification(client);
    registerCommands(client, context);
    
    context.subscriptions.push(client);
    await client.start(); // start the protocol
    // client.restart();
}


function registerNotification(client: LanguageClient) {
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
            ZSI.setProgress(params.progress);
            ZSI.updateStatusBar();
        }
    );
    client.onNotification(Notifications.ZedNotification.SET_WORKSPACE_COUNT, 
        (params: Notifications.SET_WORKSPACE_COUNT_PARAMS) => {
            log(`Workspace count updated: ${params.count}`);
            ZSI.setWorkspaceCount(params.count);
            ZSI.updateStatusBar();
        }
    );
    client.onNotification(Notifications.ZedNotification.SET_LIBRARIES_COUNT, 
        (params: Notifications.SET_LIBRARIES_COUNT_PARAMS) => {
            log(`Libraries count updated: ${params.count}`);
            ZSI.setLibrariesCount(params.count);
            ZSI.updateStatusBar();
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
                    ZSI.setUri(uri);
                    ZSI.setWorkspaceIndex(index);
                    if (fileCount !== null) {
                        ZSI.setWorkspaceFileCount(fileCount);
                    }
                    ZSI.setState(State.LOADING_WORKSPACES);
                    break;
                case WorkspaceType.LIBRARY:
                    ZSI.setUri(uri);
                    ZSI.setLibrariesIndex(index);
                    if (fileCount !== null) {
                        ZSI.setLibrariesFileCount(fileCount);
                    }
                    ZSI.setState(State.LOADING_LIBRARIES);
                    break;
            }
        }
    );
    client.onNotification(Notifications.ZedNotification.LOADING_DOCUMENTS_DONE, () => {
        log(`ZedServer loading documents done`);
        ZSI.setState(State.RUNNING);
    });

    client.onNotification(Notifications.ZedNotification.RELOADING_DIAGNOSTICS, 
        (params: Notifications.RELOADING_DIAGNOSTICS_PARAMS) => {
            log(`Reloading diagnostics: ${JSON.stringify(params)}`);
            // const uri = vscode.Uri.parse(params.uri);
            // const index = params.index;
            // const workspaceType = params.workspace_type;
            // const fileCount = params.file_count;
            ZSI.setState(State.RELOADING_DIAGNOSTICS);
        }
    );
}

function registerCommands(client: LanguageClient, context: vscode.ExtensionContext) {
    context.subscriptions.push(
        vscode.commands.registerCommand("zedserver.restart", () => {
            ZSI.setState(State.RESTARTING);
            client.restart();
        })
    );
}

// This method is called when your extension is deactivated
export function deactivate() {}
