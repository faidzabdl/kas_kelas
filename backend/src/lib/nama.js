// Kunci pembanding nama: "Faidz", "FAIDZ", " faidz  " dianggap sama.
export const kunci = (s) => String(s).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
