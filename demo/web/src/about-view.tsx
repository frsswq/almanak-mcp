import { allQuestions } from "./questions";

const repository = "https://github.com/frsswq/almanak-mcp";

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

export const AboutView = () => (
  <div className="workbench-stack">
    <h1>About Almanak</h1>
    <div className="flex flex-col gap-4">
      <p>
        Almanak connects Indonesian company filings, official statistics, and
        government records, so you can compare companies, regions, and years.
        This website is a public sample with {allQuestions.length} statistics
        for 34 provinces. Each statistic links to its official source.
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
      <h2 className="text-lg font-bold">Official sources</h2>
      <p>
        The figures come from official Indonesian publishers, such as the
        Ministry of Investment, the Ministry of Manpower, Bank Indonesia, and
        the Ministry of Finance. The sample uses more than 700 source files.
        Exports include the SHA-256 hash of each source file, so you can check
        that you have the same file.
      </p>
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
  </div>
);
