import { getLang } from "./index";

/** Inline bilingual text for the app pages: tr("Station", "Station"). */
export const tr = (en: string, fr: string) => (getLang() === "fr" ? fr : en);
export const isFr = () => getLang() === "fr";
