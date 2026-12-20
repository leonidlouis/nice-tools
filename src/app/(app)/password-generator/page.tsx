"use client";

import { useState, useSyncExternalStore } from "react";
import { Copy, Check, RefreshCw, AlertCircle, Settings2 } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const LOWER_CHARS = "abcdefghijklmnopqrstuvwxyz";
const UPPER_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const NUMBER_CHARS = "0123456789";
const SYMBOL_CHARS = "!@#$%^&*()_+~`|}{[]:;?><,./-=";

const SIMILAR_CHARS = /[il1Lo0O]/g;

function calculateStrength(password: string): { score: number; label: string; color: string } {
    if (!password) return { score: 0, label: "Too Weak", color: "bg-destructive" };
    
    // Entropy-based calculation
    let poolSize = 0;
    if (/[a-z]/.test(password)) poolSize += 26;
    if (/[A-Z]/.test(password)) poolSize += 26;
    if (/[0-9]/.test(password)) poolSize += 10;
    if (/[^A-Za-z0-9]/.test(password)) poolSize += 32;

    // E = L * log2(R)
    const entropy = password.length * Math.log2(poolSize || 1);
    
    // NIST standards for password entropy:
    // < 28 bits: Very Weak
    // 28-35 bits: Weak
    // 36-59 bits: Fair
    // 60-127 bits: Good
    // 128+ bits: Excellent
    
    // Normalize to 100 for the progress bar (cap at 128 bits for "Full")
    const score = Math.min(100, (entropy / 128) * 100);

    if (entropy < 36) return { score, label: "Weak", color: "bg-destructive" };
    if (entropy < 60) return { score, label: "Fair", color: "bg-fam-sec" };
    if (entropy < 120) return { score, label: "Good", color: "bg-fam-docs" };
    if (entropy < 128) return { score, label: "Strong", color: "bg-success" };
    return { score: 100, label: "Excellent", color: "bg-success" };
}

type PasswordOptions = {
    length: number;
    useLower: boolean;
    useUpper: boolean;
    useNumbers: boolean;
    useSymbols: boolean;
    excludeSimilar: boolean;
};

const DEFAULT_OPTIONS: PasswordOptions = {
    length: 16,
    useLower: true,
    useUpper: true,
    useNumbers: true,
    useSymbols: true,
    excludeSimilar: false,
};

function createPassword({ length, useLower, useUpper, useNumbers, useSymbols, excludeSimilar }: PasswordOptions): string {
    // Enforce at least one option is selected.
    // If all are false, we force lowercase temporarily for generation.
    const actualLower = useLower || (!useUpper && !useNumbers && !useSymbols);

    let chars = "";
    if (actualLower) chars += LOWER_CHARS;
    if (useUpper) chars += UPPER_CHARS;
    if (useNumbers) chars += NUMBER_CHARS;
    if (useSymbols) chars += SYMBOL_CHARS;

    if (excludeSimilar) {
        chars = chars.replace(SIMILAR_CHARS, "");
    }

    const array = new Uint32Array(length);
    window.crypto.getRandomValues(array);
    let generated = "";
    for (let i = 0; i < length; i++) {
        generated += chars[array[i] % chars.length];
    }
    return generated;
}

const noopSubscribe = () => () => {};

export default function PasswordGeneratorPage() {
    // Random, so only the browser generates the first password.
    const [password, setPassword] = useState(() => (typeof window === "undefined" ? "" : createPassword(DEFAULT_OPTIONS)));
    // Hydrate with the server's empty value, then show the generated one.
    const inBrowser = useSyncExternalStore(noopSubscribe, () => true, () => false);
    const shownPassword = inBrowser ? password : "";
    const [length, setLength] = useState(DEFAULT_OPTIONS.length);
    const [useLower, setUseLower] = useState(DEFAULT_OPTIONS.useLower);
    const [useUpper, setUseUpper] = useState(DEFAULT_OPTIONS.useUpper);
    const [useNumbers, setUseNumbers] = useState(DEFAULT_OPTIONS.useNumbers);
    const [useSymbols, setUseSymbols] = useState(DEFAULT_OPTIONS.useSymbols);
    const [excludeSimilar, setExcludeSimilar] = useState(DEFAULT_OPTIONS.excludeSimilar);
    const [copied, setCopied] = useState(false);

    // Settings changes regenerate the password with the new value.
    const generatePassword = (changed: Partial<PasswordOptions> = {}) => {
        setPassword(createPassword({ length, useLower, useUpper, useNumbers, useSymbols, excludeSimilar, ...changed }));
        setCopied(false);
    };

    const handleCopy = async () => {
        if (!shownPassword) return;
        try {
            await navigator.clipboard.writeText(shownPassword);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch (err) {
            console.error("Failed to copy:", err);
        }
    };

    const strength = calculateStrength(shownPassword);

    // Prevent turning off the last active switch
    const handleSwitchChange = (
        option: "useLower" | "useUpper" | "useNumbers" | "useSymbols",
        setter: React.Dispatch<React.SetStateAction<boolean>>,
        currentVal: boolean,
    ) => {
        return (checked: boolean) => {
            const activeCount = [useLower, useUpper, useNumbers, useSymbols].filter(Boolean).length;
            if (!checked && activeCount === 1 && currentVal) {
                // Do not allow turning off the last one
                return;
            }
            setter(checked);
            generatePassword({ [option]: checked });
        };
    };

    return (
        <div className="max-w-6xl mx-auto px-4 py-5 sm:py-6 space-y-6 flex-1 w-full pb-28 lg:pb-6 animate-in fade-in duration-500">

            <Card className="max-w-2xl border-border/60 shadow-sm">
                <CardHeader className="pb-4">
                    <CardTitle className="flex items-center gap-2 text-sm sm:text-base">
                        <Settings2 className="w-4 h-4" />
                        Generation Settings
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-6">
                    <div className="relative group">
                        <div className="flex items-center justify-between p-4 bg-muted/50 rounded-lg border border-border/40 min-h-[5rem] overflow-x-auto">
                            <span className="text-2xl font-mono tracking-wider text-foreground break-all pr-24">
                                {shownPassword}
                            </span>
                        </div>
                        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex gap-1 bg-muted/80 backdrop-blur-sm p-1 rounded-md shadow-sm">
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => generatePassword()}
                                title="Regenerate Password"
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                            >
                                <RefreshCw className="size-4" />
                            </Button>
                            <Button
                                variant="default"
                                size="icon"
                                onClick={handleCopy}
                                title="Copy to Clipboard"
                                className="h-8 w-8 transition-all"
                            >
                                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                            </Button>
                        </div>
                    </div>

                    <div className="space-y-2">
                        <div className="flex justify-between items-center">
                            <span className="text-sm font-medium">Password Strength</span>
                            <span className="text-sm text-muted-foreground font-medium">{strength.label}</span>
                        </div>
                        <Progress value={strength.score} className="h-2" indicatorClassName={strength.color} />
                    </div>

                    <div className="space-y-6 pt-4 border-t border-border/40">
                        <div className="space-y-4">
                            <div className="flex justify-between items-center">
                                <label className="text-sm font-medium">Password Length</label>
                                <span className="text-sm font-mono text-muted-foreground">{length}</span>
                            </div>
                            <Slider
                                value={[length]}
                                onValueChange={(val) => {
                                    setLength(val[0]);
                                    generatePassword({ length: val[0] });
                                }}
                                min={6}
                                max={128}
                                step={1}
                                className="w-full"
                            />
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="flex items-center justify-between space-x-2 border border-border/40 rounded-lg p-3">
                                <label htmlFor="lowercase" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 flex-1 cursor-pointer">
                                    Lowercase (a-z)
                                </label>
                                <Switch
                                    id="lowercase"
                                    checked={useLower}
                                    onCheckedChange={handleSwitchChange("useLower", setUseLower, useLower)}
                                />
                            </div>
                            <div className="flex items-center justify-between space-x-2 border border-border/40 rounded-lg p-3">
                                <label htmlFor="uppercase" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 flex-1 cursor-pointer">
                                    Uppercase (A-Z)
                                </label>
                                <Switch
                                    id="uppercase"
                                    checked={useUpper}
                                    onCheckedChange={handleSwitchChange("useUpper", setUseUpper, useUpper)}
                                />
                            </div>
                            <div className="flex items-center justify-between space-x-2 border border-border/40 rounded-lg p-3">
                                <label htmlFor="numbers" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 flex-1 cursor-pointer">
                                    Numbers (0-9)
                                </label>
                                <Switch
                                    id="numbers"
                                    checked={useNumbers}
                                    onCheckedChange={handleSwitchChange("useNumbers", setUseNumbers, useNumbers)}
                                />
                            </div>
                            <div className="flex items-center justify-between space-x-2 border border-border/40 rounded-lg p-3">
                                <label htmlFor="symbols" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 flex-1 cursor-pointer">
                                    Symbols (!@#$)
                                </label>
                                <Switch
                                    id="symbols"
                                    checked={useSymbols}
                                    onCheckedChange={handleSwitchChange("useSymbols", setUseSymbols, useSymbols)}
                                />
                            </div>
                            <div className="flex items-center justify-between space-x-2 border border-border/40 rounded-lg p-3">
                                <label htmlFor="excludeSimilar" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 flex-1 cursor-pointer">
                                    Exclude Similar (i, l, 1, L, o, 0, O)
                                </label>
                                <Switch
                                    id="excludeSimilar"
                                    checked={excludeSimilar}
                                    onCheckedChange={(checked) => {
                                        setExcludeSimilar(checked);
                                        generatePassword({ excludeSimilar: checked });
                                    }}
                                />
                            </div>
                        </div>
                        
                        {([useLower, useUpper, useNumbers, useSymbols].filter(Boolean).length === 1) && (
                            <div className="flex items-center gap-2 text-xs text-yellow-600 dark:text-yellow-500 bg-yellow-50 dark:bg-yellow-500/10 p-2 rounded-md">
                                <AlertCircle className="size-4" />
                                <span>At least one character type must be selected.</span>
                            </div>
                        )}
                    </div>
                </CardContent>
            </Card>

            <div className="max-w-2xl rounded-lg border border-border/40 bg-muted/30 p-4">
                <div className="flex gap-3">
                    <AlertCircle className="h-4 w-4 text-primary mt-0.5 flex-shrink-0" />
                    <div className="text-xs space-y-2">
                        <p className="font-semibold text-foreground/80">
                            How is password strength calculated?
                        </p>
                        <div className="text-muted-foreground leading-relaxed">
                            <p>
                                We use <a href="https://en.wikipedia.org/wiki/Claude_Shannon#Information_theory" target="_blank" rel="noopener noreferrer" className="text-foreground font-medium underline decoration-primary/30 underline-offset-2 hover:decoration-primary transition-colors">Information Entropy</a> (pioneered by Claude Shannon) to measure unpredictability in bits. 
                                It&apos;s calculated as <code className="bg-muted px-1 rounded text-[10px]">L * log2(R)</code>, where <code className="bg-muted px-1 rounded text-[10px]">L</code> is length and <code className="bg-muted px-1 rounded text-[10px]">R</code> is the character pool size.
                            </p>
                            <div className="pt-2">
                                <p>
                                    Following <a href="https://pages.nist.gov/800-63-3/sp800-63b.html#memo-secret" target="_blank" rel="noopener noreferrer" className="text-foreground font-medium underline decoration-primary/30 underline-offset-2 hover:decoration-primary transition-colors">NIST standards</a>, we categorize strength: 
                                    <span className="block mt-1 pl-2 border-l-2 border-primary/20">• &lt; 36 bits: Weak</span>
                                    <span className="block pl-2 border-l-2 border-primary/20">• 60-120 bits: Good</span>
                                    <span className="block pl-2 border-l-2 border-primary/20">• 128+ bits: Excellent</span>
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
