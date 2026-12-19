import { useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  Circle,
  CircleCheck,
  CircleDashed,
  Clock3,
  FileText,
  Kanban,
  ListChecks,
  Pin,
  Users,
} from "lucide-react";
import { docLink, documents, lanes, tasks } from "./fixtures";
import { Link, Empty, Input, Select, Tabs } from "./ui";
import { Landscape } from "./Landscape";
type Doc = (typeof documents)[number];
export function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className={
        "avatar " +
        (name.startsWith("T")
          ? "violet"
          : name.startsWith("I")
            ? "amber"
            : "mint")
      }
    >
      {name
        .split(" ")
        .map((word) => word[0])
        .join("")}
    </span>
  );
}
export function DocList({ items }: { items: Doc[] }) {
  return items.length ? (
    <ul className="list">
      {items.map((doc) => (
        <li key={doc.id}>
          <Link href={docLink(doc.id)}>
            <span className={"tile " + doc.tone}>
              <doc.icon />
            </span>
            <span className="grow min-w-0">
              <strong>{doc.title}</strong>
              <small>{doc.owner}</small>
            </span>
            <small>{doc.time}</small>
          </Link>
        </li>
      ))}
    </ul>
  ) : (
    <Empty>No matching sample documents.</Empty>
  );
}
function Heading({
  title,
  href,
  icon: Icon,
}: {
  title: string;
  href: string;
  icon: typeof Clock3;
}) {
  return (
    <div className="between">
      <h2>
        <Icon />
        {title}
      </h2>
      <Link className="more" href={href}>
        View all<span className="sr-only"> {title}</span>
        <ArrowRight />
      </Link>
    </div>
  );
}
export function Home() {
  return (
    <>
      <section className="hero">
        <Landscape />
        <div>
          <p>
            <CalendarDays />
            Monday, December 14
          </p>
          <h1>Welcome back, Maya</h1>
          <Link className="button primary" href="#/documents">
            <FileText />
            Browse documents
            <ArrowRight />
          </Link>
        </div>
      </section>
      <section>
        <h2>
          <Pin />
          Pinned
        </h2>
        <div className="pins">
          {documents.slice(0, 2).map((doc) => (
            <Link key={doc.id} href={docLink(doc.id)}>
              <div className={"cover " + doc.tone}>
                <span>
                  <doc.icon />
                </span>
              </div>
              <strong>{doc.title}</strong>
              <small>Document · {doc.time}</small>
            </Link>
          ))}
          <Link href="#/boards">
            <div className="cover amber">
              <span>
                <Kanban />
              </span>
            </div>
            <strong>Release planning</strong>
            <small>Task board · 6 tasks</small>
          </Link>
        </div>
      </section>
      <div className="split">
        <section>
          <Heading title="Recent documents" href="#/documents" icon={Clock3} />
          <DocList items={documents.slice(0, 5)} />
        </section>
        <section>
          <Heading title="My tasks" href="#/boards" icon={ListChecks} />
          <ul className="list">
            {tasks
              .filter((t) => t.owner === "Maya Chen")
              .map((t) => (
                <li key={t.name}>
                  <Link href="#/boards">
                    {t.lane === 2 ? (
                      <CircleCheck className="accent" />
                    ) : t.lane === 1 ? (
                      <CircleDashed className="accent" />
                    ) : (
                      <Circle />
                    )}
                    <span className="grow">
                      <strong>{t.name}</strong>
                      <small>{lanes[t.lane]}</small>
                    </span>
                    <small className={t.due === "Today" ? "attention" : ""}>
                      {t.due}
                    </small>
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      </div>
    </>
  );
}
export function Library({ shared }: { shared: boolean }) {
  const [filter, setFilter] = useState("");
  return (
    <section>
      <h1>{shared ? "Shared documents" : "Documents"}</h1>
      <p>
        {shared
          ? "Sample documents by other Harbor Lab teammates."
          : "Open a read-only sample. Editing is planned."}
      </p>
      <Input
        type="search"
        label="Filter documents"
        placeholder="Filter documents"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <DocList
        items={documents.filter(
          (d) =>
            (!shared || d.owner !== "Maya Chen") &&
            d.title.toLowerCase().includes(filter.trim().toLowerCase()),
        )}
      />
    </section>
  );
}
export function DocumentView({ doc }: { doc: Doc }) {
  return (
    <article>
      <div className={"cover " + doc.tone}>
        <span>
          <doc.icon />
        </span>
      </div>
      <h1>{doc.title}</h1>
      <div className="byline">
        <Avatar name={doc.owner} />
        {doc.owner}
        <span>Read only</span>
      </div>
      <p>{doc.intro}</p>
      <h2>{doc.section}</h2>
      <p>{doc.detail}</p>
      <aside>
        <strong>Next step</strong>
        <p>Bring one open question to the release review.</p>
        <Link className="more" href="#/boards">
          Release planning <ArrowRight />
        </Link>
      </aside>
      <details>
        <summary>Save status examples</summary>
        <p>
          Illustrations only. This read-only preview has no document storage or
          sync.
        </p>
        <ol className="rail">
          <li>
            <Circle />
            Local draft · 2 changes pending
          </li>
          <li>
            <CircleDashed />
            Connecting to the service
          </li>
          <li>
            <CircleCheck />
            Changes confirmed by the server
          </li>
        </ol>
      </details>
    </article>
  );
}
export function Notifications() {
  return (
    <section>
      <h1>Notifications</h1>
      <p>Sample activity · Live alerts are planned.</p>
      <Tabs
        labels={["All", "Mentions", "Unread"]}
        label="Notification filter"
        render={(index) =>
          index === 2 ? (
            <Empty>No unread sample notifications.</Empty>
          ) : (
            <ul className="list">
              {[
                "Iris mentioned Maya in Weekly team notes",
                "Theo updated Design system",
              ]
                .slice(0, index === 1 ? 1 : 2)
                .map((line, i) => (
                  <li key={line}>
                    <Link href={i ? "#/documents/system" : "#/documents/notes"}>
                      <Users />
                      {line}
                      <ArrowRight />
                    </Link>
                  </li>
                ))}
            </ul>
          )
        }
      />
    </section>
  );
}
export function Board() {
  const [lane, setLane] = useState("0");
  return (
    <section>
      <h1>Release planning</h1>
      <p>Task board preview · Moving and editing tasks is planned.</p>
      <div className="lane-picker">
        <Select
          label="Lane"
          value={lane}
          onChange={(e) => setLane(e.target.value)}
        >
          {lanes.map((name, i) => (
            <option value={i} key={name}>
              {name}
            </option>
          ))}
        </Select>
      </div>
      <div className="board">
        {lanes.map((name, i) => (
          <section key={name} className={String(i) === lane ? "chosen" : ""}>
            <h2>
              {i === 2 ? <Check /> : i === 1 ? <CircleDashed /> : <Circle />}
              {name} <small>{tasks.filter((t) => t.lane === i).length}</small>
            </h2>
            {tasks
              .filter((t) => t.lane === i)
              .map((t) => (
                <div className="task" key={t.name}>
                  <span
                    className={
                      t.tag === "Design"
                        ? "violet"
                        : t.tag === "Content"
                          ? "mint"
                          : "amber"
                    }
                  >
                    {t.tag}
                  </span>
                  <h3>{t.name}</h3>
                  <small>
                    <Avatar name={t.owner} />
                    {t.owner}
                  </small>
                  <small>
                    <CalendarDays />
                    {t.due}
                  </small>
                </div>
              ))}
          </section>
        ))}
      </div>
    </section>
  );
}
