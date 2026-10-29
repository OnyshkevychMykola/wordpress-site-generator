type CopyName = "uk" | "en";

type WeddingCopy = {
  pageTitle: string;
  names: [string, string];
  tagline: string;
  storyTitle: string;
  story: string;
  dateTitle: string;
  month: string;
  day: string;
  when: string;
  locationTitle: string;
  places: Array<{ title: string; text: string }>;
  planTitle: string;
  plan: Array<{ time: string; title: string }>;
  notesTitle: string;
  notes: string[];
  footer: string;
};

const weddingCopy: Record<CopyName, WeddingCopy> = {
  uk: {
    pageTitle: "Запрошення",
    names: ["Олена", "Андрій"],
    tagline: "Запрошуємо розділити з нами цей день",
    storyTitle: "Про нас",
    story: "Після спільних днів, подорожей і тихих вечорів ми хочемо відсвяткувати початок наступного розділу разом із вами.",
    dateTitle: "Дата",
    month: "Червень 2027",
    day: "14",
    when: "Неділя, 14:00",
    locationTitle: "Локації",
    places: [
      { title: "Церемонія", text: "Місце церемонії повідомляємо ближче до дня свята." },
      { title: "Святкування", text: "Зала для гостей, адреса буде в цьому ж блоці." },
    ],
    planTitle: "Програма",
    plan: [
      { time: "14:00", title: "Церемонія" },
      { time: "16:00", title: "Збір гостей" },
      { time: "17:00", title: "Вечеря" },
      { time: "22:00", title: "Завершення вечора" },
    ],
    notesTitle: "Побажання",
    notes: [
      "Дрескоду немає. Будемо раді святковому одягу.",
      "Найкращий подарунок — ваш настрій і присутність.",
      "Будемо щасливі бачити вас поруч.",
    ],
    footer: "Чекаємо на вас",
  },
  en: {
    pageTitle: "Invitation",
    names: ["Olena", "Andrii"],
    tagline: "Join us for this day",
    storyTitle: "Our story",
    story: "After shared days, trips, and quiet evenings, we want to celebrate the next chapter with you.",
    dateTitle: "Date",
    month: "June 2027",
    day: "14",
    when: "Sunday, 14:00",
    locationTitle: "Places",
    places: [
      { title: "Ceremony", text: "We will share the ceremony place closer to the day." },
      { title: "Celebration", text: "The reception hall address will sit in this block." },
    ],
    planTitle: "Plan",
    plan: [
      { time: "14:00", title: "Ceremony" },
      { time: "16:00", title: "Guest arrival" },
      { time: "17:00", title: "Dinner" },
      { time: "22:00", title: "End of the evening" },
    ],
    notesTitle: "Notes",
    notes: [
      "There is no dress code. Festive clothes are welcome.",
      "The best gift is your company.",
      "We would be glad to see you there.",
    ],
    footer: "We hope to see you",
  },
};

function heading(title: string): string {
  return `<div class="wedding-heading-row"><span class="wedding-line"></span><h2 class="wedding-heading">${title}</h2><span class="wedding-line"></span></div>`;
}

export function weddingPageTitle(language: CopyName): string {
  return weddingCopy[language].pageTitle;
}

export function weddingHome(language: CopyName): string {
  const copy = weddingCopy[language];
  const places = copy.places.map((place) => `<article class="wedding-place"><h3>${place.title}</h3><p>${place.text}</p></article>`).join("");
  const plan = copy.plan.map((item) => `<li><span>${item.time}</span>${item.title}</li>`).join("");
  const notes = copy.notes.map((note) => `<li>${note}</li>`).join("");
  return `<div class="wedding-page">
<section class="wedding-hero">
  <p class="wedding-names"><span>${copy.names[0]}</span><span class="wedding-name-second">${copy.names[1]}</span></p>
  <div class="wedding-rule"></div>
  <p class="wedding-tagline">${copy.tagline}</p>
</section>
<section class="wedding-section">
  ${heading(copy.storyTitle)}
  <p class="wedding-story">${copy.story}</p>
</section>
<section class="wedding-section">
  ${heading(copy.dateTitle)}
  <div class="wedding-calendar">
    <p class="wedding-month">${copy.month}</p>
    <p class="wedding-day">${copy.day}</p>
    <p class="wedding-when">${copy.when}</p>
  </div>
</section>
<section class="wedding-section">
  ${heading(copy.locationTitle)}
  <div class="wedding-places">${places}</div>
</section>
<section class="wedding-section">
  ${heading(copy.planTitle)}
  <ol class="wedding-plan">${plan}</ol>
</section>
<section class="wedding-section">
  ${heading(copy.notesTitle)}
  <ul class="wedding-notes">${notes}</ul>
</section>
</div>`;
}

export function weddingHeader(): string {
  return `<!-- wp:group {"tagName":"header","className":"wedding-header"} -->
<header class="wp-block-group wedding-header"></header>
<!-- /wp:group -->
`;
}

export function weddingFooter(language: CopyName): string {
  const copy = weddingCopy[language];
  const joiner = language === "en" ? "and" : "та";
  return `<!-- wp:group {"tagName":"footer","className":"wedding-footer"} -->
<footer class="wp-block-group wedding-footer"><p>${copy.footer}</p><p class="wedding-footer-names">${copy.names[0]} ${joiner} ${copy.names[1]}</p></footer>
<!-- /wp:group -->
`;
}
