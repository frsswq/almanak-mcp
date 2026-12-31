import { answer, yearsFor } from "../../model.mjs";
import type { Filters, Question, Source } from "./questions";
import { allQuestions, shareUrl, sourceName, views } from "./questions";

const repository = "https://github.com/frsswq/almanak-mcp";

const fullDataset = [
  "Removed",
  "Removed",
  "Removed",
  "Removed",
  "Removed",
  "Removed",
  "Removed",
  "Removed",
  "Removed",
  "Removed",
  "Removed",
  "Removed",
  "And more",
];

const links = [
  {
    label: "Source code on GitHub",
    href: repository,
    icon: "/github-mark.svg",
  },
  {
    label: "Author on LinkedIn",
    href: "https://www.linkedin.com/in/farissaifuddinwafiq",
    icon: "/linkedin-mark.svg",
  },
];

const latestYear = (question: Question) => yearsFor(question).at(-1) ?? 2025;

const questionsByPublisher = () => {
  const grouped = new Map<string, Set<Question>>();
  for (const question of allQuestions) {
    const sources: Source[] = answer({
      question,
      province: "3200",
      food: "rice",
      year: latestYear(question),
    }).selected.sources;
    for (const item of sources) {
      const name = sourceName(item);
      grouped.set(name, (grouped.get(name) ?? new Set()).add(question));
    }
  }
  return [...grouped].toSorted(([a], [b]) => a.localeCompare(b));
};

export const AboutView = ({
  filters,
  change,
}: {
  filters: Filters;
  change: (next: Partial<Filters>) => void;
}) => (
  <div className="workbench-stack">
    <h1>About Almanak</h1>
    <div className="flex flex-col gap-4">
      <p>
        Almanak connects Indonesian company filings, official statistics, and
        government records, so you can compare companies, regions, and years.
        This website is a public sample with {allQuestions.length} statistics
        for 34 provinces.
      </p>
      <ul className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
        {links.map((link) => (
          <li key={link.href}>
            <a
              className="inline-flex items-center gap-2 underline underline-offset-4"
              href={link.href}
            >
              <img src={link.icon} alt="" width="20" height="20" />
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </div>

    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-bold">Full dataset</h2>
      <ul className="list-disc pl-5">
        {fullDataset.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <a
        className="w-fit underline underline-offset-4"
        href={`${repository}#use-the-indonesian-data`}
      >
        Request the full dataset
      </a>
    </section>

    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-bold">New provinces in Papua</h2>
      <p>
        Four provinces were created in Papua in 2022. Most statistics count them
        in Papua or Papua Barat, so that years stay comparable. Recent
        unemployment, poverty, human development, and health insurance figures
        for Papua and Papua Barat leave them out.
      </p>
    </section>

    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-bold">Sources on this website</h2>
      <dl className="publishers">
        {questionsByPublisher().map(([publisher, questions]) => (
          <div key={publisher}>
            <dt>{publisher}</dt>
            <dd>
              <ul className="flex flex-wrap gap-x-4">
                {[...questions].map((question) => (
                  <li key={question}>
                    <a
                      className="source"
                      href={shareUrl({
                        ...filters,
                        mode: "map",
                        question,
                        year: latestYear(question),
                      })}
                      onClick={(event) => {
                        if (!(
                          event.metaKey ||
                          event.ctrlKey ||
                          event.shiftKey
                        )) {
                          event.preventDefault();
                          change({
                            mode: "map",
                            question,
                            year: latestYear(question),
                          });
                        }
                      }}
                    >
                      {views[question].label}
                    </a>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  </div>
);
