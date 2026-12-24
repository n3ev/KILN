import { BrandSystem, StorefrontBuild } from "@kiln/contracts";
import { faceWeight } from "@kiln/design-engine";
import "../app/styles/brand-fonts.css";
import { sentenceCase } from "../lib/labels";
import type { ArtifactView } from "../lib/view-contracts";
import { CatalogueReading } from "./catalogue-reading";
import { ReadingValue, containsFiller } from "./reading-value";

/** The brand wearing its own tokens. Swatches alone never show whether a palette works. */
function BrandSpecimen({ brand }: { brand: BrandSystem }) {
  const { palette, typePairing, edges } = brand.tokens;
  const { roles } = palette;
  return (
    <div className="k-brand-specimen" style={{ background: roles.background, color: roles.text, borderColor: roles.border }}>
      <p style={{ fontFamily: `"${typePairing.display.family}", ${typePairing.display.fallbacks.join(", ")}`, fontWeight: faceWeight(typePairing, "display") }}>{brand.chosenName}</p>
      <p style={{ fontFamily: `"${typePairing.text.family}", ${typePairing.text.fallbacks.join(", ")}`, fontWeight: faceWeight(typePairing, "text"), color: roles.textMuted }}>{brand.voice.writes[0]}</p>
      <span style={{ background: roles.accent, color: roles.accentText, borderRadius: edges.radii["md"] }}>Main button</span>
    </div>
  );
}

function BrandReading({ content }: { content: unknown }) {
  const parsed = BrandSystem.safeParse(content);
  if (!parsed.success) return <ReadingValue value={content} />;
  const brand = parsed.data;
  const { typePairing } = brand.tokens;
  return (
    <div className="k-brand-reading">
      <header><span>Chosen direction</span><h3>{brand.chosenName}</h3><p>{brand.visualDirection.brief}</p></header>
      <BrandSpecimen brand={brand} />
      <section><h4>Palette</h4><div className="k-brand-ramps">{brand.tokens.palette.ramps.map((ramp) => (
        <div key={ramp.name}><small>{sentenceCase(ramp.name)}</small><div>{ramp.stops.map((stop) => <span key={stop.step} title={`${ramp.name} ${stop.step}, ${stop.hex}`} style={{ backgroundColor: stop.hex }} />)}</div></div>
      ))}</div></section>
      <section><h4>Type</h4><p>{typePairing.display.family} for display, {typePairing.text.family} for reading. {sentenceCase(typePairing.character)} in character.</p></section>
      <section><h4>Voice</h4><dl className="k-brand-voice">{brand.voice.attributes.map((item) => <div key={item.attribute}><dt>{item.attribute}</dt><dd>{item.whichMeans}</dd></div>)}</dl></section>
      <section><h4>Would write</h4>{brand.voice.writes.map((line) => <blockquote key={line}>{line}</blockquote>)}<h4>Would never write</h4>{brand.voice.neverWrites.map((line) => <p key={line} className="k-brand-never">{line}</p>)}</section>
      <section><h4>Photography</h4><p>{brand.visualDirection.photographyStyle} {brand.visualDirection.lighting} {brand.visualDirection.composition}</p></section>
    </div>
  );
}

function StorefrontReading({ content }: { content: unknown }) {
  const parsed = StorefrontBuild.safeParse(content);
  if (!parsed.success) return <ReadingValue value={content} />;
  const build = parsed.data;
  let previewUrl: string | undefined;
  // A sandbox build has an invented address. Somebody else may own it, so it is never loaded or linked.
  if (build.storefrontUrl && !build.sandbox) {
    try {
      const url = new URL(build.storefrontUrl);
      if (url.protocol === "https:" || url.protocol === "http:") previewUrl = url.href;
    } catch { /* the contract report remains available below */ }
  }
  return (
    <div className="k-storefront-reading">
      <header><h3>{sentenceCase(build.provider)} storefront</h3><p>{build.sandbox ? "Sandbox" : "Live"}, {build.pages.length} pages, {build.payments.testModeVerified ? "test checkout verified" : `${sentenceCase(build.payments.provider)} checkout`}</p></header>
      {previewUrl ? <><iframe title="Storefront artifact preview" src={previewUrl} sandbox="" referrerPolicy="no-referrer" loading="lazy" /><a href={previewUrl} target="_blank" rel="noreferrer">Open storefront in a new tab</a></> : build.sandbox ? <p className="k-filler-note">This store was simulated, so there is no address to open. Connect the real account to build one.</p> : null}
      <ReadingValue value={{ pages: build.pages, navigation: build.navigation, shipping: build.shipping, tax: build.tax }} />
    </div>
  );
}

function Reading({ artifact }: { artifact: ArtifactView }) {
  if (artifact.type === "brand_system") return <BrandReading content={artifact.content} />;
  if (artifact.type === "storefront_build") return <StorefrontReading content={artifact.content} />;
  if (artifact.type === "product_catalogue") return <CatalogueReading content={artifact.content} />;
  return <ReadingValue value={artifact.content} />;
}

export function ArtifactReading({ artifact }: { artifact: ArtifactView }) {
  return (
    <>
      {containsFiller(artifact.content) ? (
        <p className="k-filler-note">Built offline. Faded passages are stand-ins from the simulated model and become real writing once a model key is connected.</p>
      ) : null}
      <Reading artifact={artifact} />
    </>
  );
}
