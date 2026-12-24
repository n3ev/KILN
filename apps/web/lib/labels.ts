const PROVIDERS: Readonly<Record<string, string>> = {
  shopify: "Shopify", stripe: "Stripe", analytics: "Analytics", resend: "Resend", "cal-com": "Cal.com", ads: "Ad accounts", github: "GitHub", kiln: "KILN",
};
export const providerName = (provider: string): string => PROVIDERS[provider] ?? provider;

const PLAYBOOKS: Readonly<Record<string, string>> = {
  "physical-shopify": "Physical products", "digital-product": "Digital product", "local-service": "Local service",
};
export const playbookName = (id: string): string => PLAYBOOKS[id] ?? id;

/** `product_catalogue` and `artifact.written` both become words. */
export const sentenceCase = (value: string): string => {
  const words = value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_.-]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
