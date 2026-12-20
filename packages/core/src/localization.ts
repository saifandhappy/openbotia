export interface LocalizedText {
  key: string;
  fallback: string;
}

export interface TextTranslator {
  translate(key: string, variables?: Readonly<Record<string, unknown>>, locale?: string): string;
}
