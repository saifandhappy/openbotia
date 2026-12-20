import { en } from "./catalogues/en.js";
import { CatalogueTranslator } from "./translator.js";

export { CatalogueTranslator } from "./translator.js";
export type { MessageCatalogue } from "./translator.js";
export { en } from "./catalogues/en.js";

export const defaultTranslator = new CatalogueTranslator({ en });
