import * as vscode from 'vscode';

import { LSP_VERSION } from "./project";
import { getBinaryRelease } from "./lsp";


interface StatusBarConfig {
    readonly text: string;
    readonly color?: vscode.ThemeColor;
    readonly backgroundColor?: vscode.ThemeColor;
}

export enum State {
    STOPPED,
    LOADING_WORKSPACES,
    LOADING_LIBRARIES,
    RELOADING_DIAGNOSTICS,
    RUNNING,
    RESTARTING,
}



export class ZedScriptsInterface {
    context: vscode.ExtensionContext;

    // status bar
    statusBar: vscode.StatusBarItem;
    state: State = State.STOPPED;

    _progress: number = 0;
    _uri: vscode.Uri = vscode.Uri.parse("unknown");
    _workspaceCount: number = 0;
    _workspaceNumber: number = 0;
    _workspaceFileCount: number = 0;
    _librariesCount: number = 0;
    _librariesNumber: number = 0;
    _librariesFileCount: number = 0;

    constructor(context: vscode.ExtensionContext) {
        this.context = context;
        this.statusBar = this.initializeStatusBar();
    }

    updateStatusBar(): void {
        // set current config
        const config = this.getStatusBarConfig();
        this.statusBar.text = config.text;
        this.statusBar.color = config.color;
        this.statusBar.backgroundColor = config.backgroundColor;

        // update tooltip
        this.statusBar.tooltip = this.createTooltip();

        // if we finished loading the workspace and there are no
        // files in it, then ZedScripts is currently useless in the 
        // workspace, so we just hide the interface
        if (
            this._workspaceFileCount == 0
            && this._workspaceCount == this._workspaceNumber
            && process.env.ZEDSCRIPTS_DEBUG_MODE === "0"
        ) {
            this.statusBar.hide();
            return;
        } else {
            this.statusBar.show();
        }
    }

    initializeStatusBar(): vscode.StatusBarItem {
        const statusBar = vscode.window.createStatusBarItem(
            vscode.StatusBarAlignment.Left, 0
        );
        statusBar.command = "ZedScripts.showInfo";
        return statusBar;
    }


    getStatusBarConfig(): StatusBarConfig {
        const progressCounter = this.getProgress();
        const configs: Record<State, StatusBarConfig> = {
            [State.STOPPED]: {
                text: "$(debug-stop) ZedScripts",
            },
            [State.LOADING_WORKSPACES]: {
                text: "$(sync~spin) ZedScripts: loading workspaces... " + progressCounter,
                color: new vscode.ThemeColor("statusBarItem.warningBackground"),
            },
            [State.LOADING_LIBRARIES]: {
                text: "$(sync~spin) ZedScripts: loading libraries... " + progressCounter,
                color: new vscode.ThemeColor("statusBarItem.warningBackground"),
            },
            [State.RELOADING_DIAGNOSTICS]: {
                text: "$(sync~spin) ZedScripts: reloading diagnostics... " + progressCounter,
                color: new vscode.ThemeColor("statusBarItem.warningBackground"),
            },
            [State.RUNNING]: {
                text: "$(check) ZedScripts",
            },
            [State.RESTARTING]: {
                text: "$(sync~spin) ZedScripts: restarting...",
                color: new vscode.ThemeColor("statusBarItem.warningBackground"),
            },
        };
        return configs[this.state];
    }

    getCommandsTooltip(): string {
        return "[$(debug-restart) Restart](command:zedserver.restart)";
    }


    private createTooltip(): vscode.MarkdownString {
        const tooltip = new vscode.MarkdownString(undefined, true);
        tooltip.isTrusted = true;

        switch (this.state) {
            case State.STOPPED:
                tooltip.appendMarkdown("ZedScripts is currently OFF.");
                break;
            case State.LOADING_WORKSPACES:
                tooltip.appendMarkdown("ZedScripts is loading workspace:" + this._uri.fsPath);
                break;
            case State.LOADING_LIBRARIES:
                tooltip.appendMarkdown("ZedScripts is loading library: " + this._uri.fsPath);
                break;
            case State.RUNNING:
                tooltip.appendMarkdown("ZedScripts is loaded.");
                break;
        }
        

        // add tooltip about workspaces and libraries
        tooltip.appendMarkdown(`\n\n-----\n\n`);
        tooltip.appendMarkdown(`\n\nWorkspaces: ${this._workspaceNumber} / ${this._workspaceCount} (${this._workspaceFileCount} files)`);
        tooltip.appendMarkdown(`\n\nLibraries: ${this._librariesNumber} / ${this._librariesCount} (${this._librariesFileCount} files)`);

        tooltip.appendMarkdown(`\n\n-----\n\n`);
        const binaryReleaseLink = getBinaryRelease(LSP_VERSION);
        tooltip.appendMarkdown(`\n\n*LSP Version: [${LSP_VERSION}](${binaryReleaseLink})*`);
        tooltip.appendMarkdown(`\n\n${this.getCommandsTooltip()}`);


        // tooltip.appendMarkdown("Hello World!");
        // tooltip.appendMarkdown('\n\n')

        // if (this.activeWorkspace) {
        //     tooltip.appendMarkdown(formatText(
        //         DefaultText.STATUS_BAR_TOOLTIP_PROCESSING, {
        //             workspaceType: this.activeWorkspace.workspaceType
        //         }));
        //     if (this.activeWorkspace.isLoading) {
        //         tooltip.appendMarkdown('\n\n');
        //         tooltip.appendMarkdown(`${this.getFileCounter()}`);
        //     }
        // } else if (this.state !== State.RUNNING) {
        //     tooltip.appendMarkdown(DefaultText.STATUS_BAR_TOOLTIP_LOADING);
        // } else {
        //     tooltip.appendMarkdown(DefaultText.STATUS_BAR_TOOLTIP_LOADED);
        // }

        return tooltip;
    }

    private getProgress(): string {
        return `${Math.floor(this._progress)}%`;
    }


// STATE UPDATERS

    setState(state: State): void {
        this.state = state;
        this.updateStatusBar();
    }

    resetInterface(): void {
        this._progress = 0;
        this._workspaceCount = 0;
        this._workspaceNumber = 0;
        this._workspaceFileCount = 0;
        this._librariesCount = 0;
        this._librariesNumber = 0;
        this._librariesFileCount = 0;
    }

    setProgress(progress: number): void {
        this._progress = progress;
    }

    setUri(uri: vscode.Uri): void {
        this._uri = uri;
    }

    setWorkspaceCount(amount: number): void {
        this._workspaceCount = amount;
    }
    setWorkspaceIndex(number: number): void {
        this._workspaceNumber = number;
    }
    setWorkspaceFileCount(count: number): void {
        this._workspaceFileCount = count;
    }

    setLibrariesCount(count: number): void {
        this._librariesCount = count;
    }
    setLibrariesIndex(number: number): void {
        this._librariesNumber = number;
    }
    setLibrariesFileCount(count: number): void {
        this._librariesFileCount = count;
    }
}