/**
 * The qaris the reader can choose from: Ḥafṣ recordings that Quran Foundation serves one file per āyah, with the time of
 * each word. `id` is the recitation's number in its API (/resources/recitations). Each one was checked on all 6,236
 * āyāt against the app's words before it joined the list: see assets/quran/SOURCES.md.
 */
export type Reciter = { id: number; en: string; ar: string };

export const RECITERS: readonly Reciter[] = [
  { id: 6, en: "Mahmoud Khalil Al-Husary", ar: "محمود خليل الحصري" },
  { id: 12, en: "Al-Husary, teaching pace", ar: "الحصري، المصحف المعلّم" },
  { id: 9, en: "Mohamed Siddiq Al-Minshawi", ar: "محمد صديق المنشاوي" },
  { id: 2, en: "Abdul Basit Abdus Samad", ar: "عبد الباسط عبد الصمد" },
  { id: 7, en: "Mishary Rashid Al-Afasy", ar: "مشاري راشد العفاسي" },
];

/** The chosen reciter; the first when the stored choice is no longer on the list. */
export const reciterOf = (id: number): Reciter => RECITERS.find((r) => r.id === id) ?? RECITERS[0];
