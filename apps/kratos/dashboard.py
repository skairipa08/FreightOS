from datetime import datetime
import psycopg
import streamlit as st

from kratos.db import read_rows
from kratos.export import as_csv, as_xlsx
from kratos.model import SEGMENTS


st.set_page_config(page_title="Kratos Lead Engine", page_icon="📋", layout="wide")
st.html("""
<style>
    .stMainBlockContainer { max-width: 82rem; padding-top: 2.6rem; }
    .kratos-heading {
        border-top: 5px solid #08634D;
        padding-top: 1rem;
        margin-bottom: .5rem;
    }
    .kratos-heading h1 {
        color: #0B1015;
        font-size: clamp(2rem, 4.8vw, 3.4rem);
        line-height: 1.05;
        letter-spacing: -.04em;
        margin: 0;
    }
    .kratos-heading p { color: #384D59; margin: .5rem 0 0; }
    [data-testid="stMetricValue"] { font-variant-numeric: tabular-nums; }
    @media (max-width: 640px) {
        .stMainBlockContainer { padding-top: 1.6rem; }
    }
</style>
<header class="kratos-heading">
    <h1>Kratos Lead Engine</h1>
    <p>Kurumsal adaylar ve açık rızalı sürücü kayıtları</p>
</header>
""")

try:
    records = read_rows()
except (psycopg.Error, ValueError):
    st.error("Aday kayıtları açılamadı. Yerel PostgreSQL bağlantısını ve Kratos kurulumunu kontrol edin.")
    st.stop()

organizations = sum(row["segment"] != "driver" for row in records)
publishers = sorted({proof["publisher"] for row in records for proof in row["sources"]})
metrics = st.columns(3)
metrics[0].metric("Kurumsal aday", f"{organizations:,}".replace(",", "."))
metrics[1].metric("Açık rızalı sürücü", len(records) - organizations)
metrics[2].metric("Kaynak yayıncısı", len(publishers))

st.divider()
st.subheader("Aday listesi")
if not records:
    st.info("Liste boş. İlk 20 Türkiye kaydı doğrulandığında liste burada görünür.")
    st.stop()

query = st.text_input("Kurum adı, takma ad veya kayıt kodu", placeholder="Listede ara").strip().casefold()
filters = st.columns([1.3, 0.8, 1.3, 1])
segments = filters[0].multiselect("Segment", list(SEGMENTS), format_func=SEGMENTS.__getitem__)
cities = filters[1].multiselect("İl", list(dict.fromkeys(row["city"] for row in records)))
sources = filters[2].multiselect("Kaynak", publishers)
minimum = filters[3].slider("En düşük puan", 0, 100, 0)
filtered = [
    row for row in records
    if (not query or query in row["name"].casefold() or query in row["lead_key"])
    and (not segments or row["segment"] in segments)
    and (not cities or row["city"] in cities)
    and (not sources or any(proof["publisher"] in sources for proof in row["sources"]))
    and row["score"] >= minimum
]

st.caption(f"{len(filtered):,} / {len(records):,} kayıt".replace(",", "."))
if not filtered:
    st.info("Bu filtrelerle eşleşen aday yok.")
    st.stop()

table = [
    {"Aday": row["name"], "Kategori": SEGMENTS[row["segment"]], "İl": row["city"], "Sektör": row["activity"],
     "Telefon": row["phone"], "E-posta": row["email"], "Web sitesi": row["verified_website"],
     "Sosyal profil": row["social"], "İletişim bağlantısı": row["relay"],
     "Puan": row["score"], "Kaynak": row["source_url"]}
    for row in filtered
]
st.dataframe(
    table, hide_index=True, width="stretch", height=min(485, 40 + 35 * len(table)),
    column_config={
        "Puan": st.column_config.ProgressColumn("Puan", min_value=0, max_value=100, format="%d"),
        "Kaynak": st.column_config.LinkColumn("Kaynak", display_text="Kaynağı aç"),
    },
)
csv_column, xlsx_column, _ = st.columns([1, 1, 2])
csv_column.download_button(
    "CSV indir", as_csv(filtered), "kratos-prospects.csv", "text/csv", on_click="ignore",
)
xlsx_column.download_button(
    "XLSX indir", as_xlsx(filtered), "kratos-prospects.xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", on_click="ignore",
)

with st.expander("Adayın puan ve kaynak ayrıntıları"):
    selected = st.selectbox(
        "İncelenecek aday", range(len(filtered)), index=None, placeholder="Aday seçin",
        format_func=lambda index: " · ".join(filter(None, (
            filtered[index]["name"], filtered[index]["lead_key"], filtered[index]["city"],
        ))),
    )
    if selected is not None:
        record = filtered[selected]
        st.write(f'{record["score"]} / 100 · Kural sürümü {record["score_version"]}')
        st.write(" · ".join(record["reasons"]))
        st.dataframe(
            [{
                "Yayıncı": proof["publisher"], "Kaynak": proof["url"], "Koşullar": proof["terms"],
                "Doğrulama tarihi": proof["updated_on"],
                "Son kontrol": datetime.fromisoformat(proof["observed_at"]).strftime("%Y-%m-%d %H:%M %Z"),
            } for proof in record["sources"]],
            hide_index=True, width="stretch",
            column_config={
                "Kaynak": st.column_config.LinkColumn("Kaynak", display_text="Aç"),
                "Koşullar": st.column_config.LinkColumn("Kullanım koşulları", display_text="Aç"),
            },
        )
