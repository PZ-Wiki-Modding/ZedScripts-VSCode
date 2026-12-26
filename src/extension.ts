import * as vscode from 'vscode';
import { 
    TransportKind,
    ServerOptions,
    LanguageClientOptions,
} from "vscode-languageclient/node";

import { log_debug } from './logger';
import { 
    LANG_ZEDSCRIPTS, 
    globalConfigDir, 
    CONFIGURATION_FILE_NAME,
} from "./project";
import { ZedClient } from './client';
import { ensureLSPBinary } from "./lsp";
import { ZedScriptsInterface } from "./interface";
import { getLSPVersion } from "./configs";

export let ZSI: ZedScriptsInterface;
export let client: ZedClient;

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
    client = new ZedClient(
        context, ZSI, 
        clientOptions, serverOptions
    )

    await client.start(); // start the protocol
}

// This method is called when your extension is deactivated
export async function deactivate() {
    if (client) {
        await client.shutdown();
    }
}
