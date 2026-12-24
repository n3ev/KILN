import type { SlotKey } from "@kiln/contracts";
import { emptySlots, LAST_STEP, type Archetype, type Draft } from "./brief-draft";

/** What a useful answer sounds like. Shown as the placeholder, so it teaches without adding a paragraph. */
export const EXAMPLE_ANSWERS: Readonly<Record<SlotKey, string>> = {
  problem: "I want my bike back tonight, not next Thursday.",
  customer: "Priya, 34, rides to an office in the city centre four days a week and owns one bike.",
  offer: "Same-day bicycle repair at your workplace.",
  price: "$85 a visit. The shop charges $60 and keeps the bike for five days.",
  differentiation: "The shop is cheaper. We are the only ones who come to you before you ride home.",
  channel: "Cycle-to-work groups at the eight largest offices, then local search.",
  economics: "$18 of parts and 75 minutes of a mechanic's time.",
  capital: "$4,000, and none of it borrowed.",
  commitment: "20 hours a week until March.",
  geography: "Within 12 km of the city centre. No shipping.",
  fulfilment: "A mechanic arrives with a stand and the parts, and leaves with the job done.",
  redlines: "No part fitted without a price agreed first.",
};

export const SLOT_NAMES: Readonly<Record<SlotKey, string>> = {
  problem: "The problem", customer: "The customer", offer: "What is sold", price: "The price", differentiation: "Why you",
  channel: "First buyers", economics: "Unit cost", capital: "Money to start", commitment: "Your time",
  geography: "Where", fulfilment: "Delivery", redlines: "What you will not do",
};

export const PLANS: Readonly<Record<Archetype, { label: string; build: readonly string[] }>> = {
  physical: { label: "A shop for physical products", build: ["Check the demand and what one unit really costs", "A name, a brand and a product range", "A Shopify store, built but not published", "Policies, a test order and a launch plan"] },
  digital: { label: "A digital product", build: ["Check the demand and shape the offer", "A brand, and the product itself", "Checkout and delivery of the download", "A five-email sequence and a launch plan"] },
  service: { label: "A local service", build: ["Check local demand and who else does it", "A service menu, prices and a brand", "Online booking and quote requests", "A page for each area you cover, policies and a launch plan"] },
};

const sample = (idea: string, answers: Readonly<Record<SlotKey, string>>): Draft => {
  const slots = emptySlots();
  for (const key of Object.keys(answers) as SlotKey[]) slots[key] = { status: "answered", value: answers[key], reason: "" };
  return { idea, slots, step: LAST_STEP };
};

/** Finished briefs, for anyone who wants to see a build before writing twelve answers. */
export const SAMPLE_BRIEFS: readonly { name: string; draft: Draft }[] = [
  { name: "Balcony planters", draft: sample("I want to sell self-watering planters to people who rent flats with small balconies.", {
    problem: "Plants on my balcony die every time I go away for a week.",
    customer: "Renters with a balcony under four square metres who travel for work.",
    offer: "Self-watering balcony planters",
    price: "$48 each. A plain planter is $20 and a hired plant-sitter is $25 a visit.",
    differentiation: "It hangs on a railing without drilling, which a landlord allows, and holds nine days of water.",
    channel: "Renter and balcony-garden communities, then search for railing planters.",
    economics: "$15 landed, plus $7 to pack and post.",
    capital: "$6,000 for the first batch and photographs.",
    commitment: "15 hours a week for four months.",
    geography: "Sold and shipped within the United States.",
    fulfilment: "Posted flat in one box from a small warehouse, within two working days.",
    redlines: "No claims about growing food safely, and no plastic that cannot be recycled.",
  }) },
  { name: "Course for new managers", draft: sample("I want to sell a short digital course for engineers who have just become managers.", {
    problem: "I was promoted on Friday and I have a one-to-one with my old teammate on Monday.",
    customer: "Engineers promoted within the last three months at companies with no training budget.",
    offer: "First-month digital course for new engineering managers",
    price: "$120. A coach costs $300 an hour and a book does not answer Monday's meeting.",
    differentiation: "It is ordered by the week you are in, with a script for each hard conversation.",
    channel: "Engineering newsletters and referrals from people who have taken it.",
    economics: "$4 in payment fees and hosting for each sale.",
    capital: "$1,500 for editing and recording.",
    commitment: "12 hours a week for ten weeks.",
    geography: "Sold online worldwide, in English.",
    fulfilment: "A download link and an email each Monday for four weeks.",
    redlines: "No fake countdown timers and no promise of a pay rise.",
  }) },
  { name: "Knife sharpening round", draft: sample("I want to run a mobile knife sharpening service for home cooks in Leeds.", {
    problem: "My good knife is blunt and I do not trust myself with a stone.",
    customer: "Home cooks in north Leeds who own two or three knives worth keeping.",
    offer: "Doorstep knife sharpening service",
    price: "$9 a knife, four knives minimum. Posting them away costs more and takes a week.",
    differentiation: "Done at the door in ten minutes, on the same day each month.",
    channel: "Butchers and cookware shops that already get asked, then local search.",
    economics: "$1 of abrasive a knife and about 25 minutes a stop with travel.",
    capital: "$2,200 for a belt grinder and insurance.",
    commitment: "Two days a week, all year.",
    geography: "Six postcodes in north Leeds.",
    fulfilment: "In person, on a booked round.",
    redlines: "No serrated knives, and nothing sharpened for anyone under 18.",
  }) },
];
