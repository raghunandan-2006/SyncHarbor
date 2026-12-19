import { Link } from "./ui";
import { ArrowRight } from "lucide-react";
import { Landscape } from "./Landscape";
export default function Landing() {
  return (
    <main className="landing">
      <strong className="brand">
        <span className="mark" />
        SyncHarbor
      </strong>
      <h1>Keep writing when the connection drops</h1>
      <p>
        Our goal is a shared workspace where teammates can edit offline and
        review changes when they reconnect.
      </p>
      <Link className="button primary" href="#/home">
        Explore the preview <ArrowRight />
      </Link>
      <div className="flex gap-2 flex-wrap">
        <Link className="button" href="#/login">
          Sign in
        </Link>
        <Link className="button" href="#/register">
          Create account
        </Link>
      </div>
      <small>
        Local accounts · Synthetic preview · Collaboration and offline editing
        are planned.
      </small>
      <section className="hero">
        <Landscape />
        <div>
          <h2>Launch brief</h2>
          <p className="writer">Maya · Invite design partners</p>
          <p className="writer violet">Theo · Review first impressions</p>
        </div>
      </section>
    </main>
  );
}
