import Link from "next/link";
import { Button } from "@kiln/ui";

export default function LoginPage() {
  return (
    <main className="k-login">
      <Link className="k-brand-mark" href="/">KILN</Link>
      <h1>Sign in</h1>
      <p>This copy runs on its own with a demo account, so authentication is bypassed. Nothing you do here reaches a real shop, bank or domain.</p>
      <Button asChild variant="primary"><Link href="/ventures">Open the demo workshop</Link></Button>
    </main>
  );
}
