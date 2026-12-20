import type { TextTranslator } from "@openbotia/core";

export type MessageCatalogue = Readonly<Record<string, string>>;

export class CatalogueTranslator implements TextTranslator {
  private readonly catalogues: Readonly<Record<string, MessageCatalogue>>;
  private readonly fallbackLocale: string;

  constructor(catalogues: Readonly<Record<string, MessageCatalogue>>, fallbackLocale = "en") {
    this.catalogues = catalogues;
    this.fallbackLocale = fallbackLocale;
  }

  translate(
    key: string,
    variables: Readonly<Record<string, unknown>> = {},
    locale = this.fallbackLocale,
  ): string {
    const template =
      this.catalogues[locale]?.[key] ?? this.catalogues[this.fallbackLocale]?.[key] ?? key;

    return template.replace(/\{([a-zA-Z][\w.-]*)\}/gu, (match, name: string) => {
      const value = variables[name];
      return value === undefined ? match : String(value);
    });
  }
}
