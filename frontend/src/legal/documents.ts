import privacyText from "../../../docs/legal/privacy-policy.md?raw";
import agreementText from "../../../docs/legal/user-agreement.md?raw";

export interface LegalDocument {
  path: string;
  title: string;
  text: string;
}

export const legalDocuments = {
  privacy: {
    path: "/privacy-policy",
    title: "Политика конфиденциальности",
    text: privacyText,
  },
  agreement: {
    path: "/user-agreement",
    title: "Пользовательское соглашение",
    text: agreementText,
  },
} satisfies Record<string, LegalDocument>;

export const legalEdition = "v1.0 от 25.07.2026";
