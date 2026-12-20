from datetime import date
import re
from urllib.parse import urlencode

from .model import Lead, valid_siren


BASE = "https://recherche-entreprises.api.gouv.fr"
PUBLISHER = "Insee / API Recherche d’entreprises"
TERMS = "https://www.data.gouv.fr/pages/legal/licences/etalab-2-0"
PORTAL = "https://annuaire-entreprises.data.gouv.fr/entreprise/"
COMPANIES = "5499,5505,5510,5520,5599,5605,5699,5710,5785"
COOPERATIVES = "5455,5555,5655,6317,6318"
# NAF Rev. 2 kodları segmentleri birbirinden ayırır.
ACTIVITIES = {
    "manufacturer": "10.13A,10.51A,10.71A,22.22Z,25.11Z,28.29B",
    "shipper": "46.31Z,46.32A,46.34Z,46.69A,46.90Z,47.91B",
    "logistics": "52.10A,52.10B,52.24B,52.29A,52.29B",
    "fleet": "49.41A,49.41B,49.41C,49.42Z",
    "cooperative": "",
    "creator": "59.11A,59.11B,59.11C,59.12Z",
}


def search_url(segment: str, page: int) -> str:
    params = {
        "page": page, "per_page": 25, "minimal": "true", "include": "siege",
        "etat_administratif": "A",
        "nature_juridique": COOPERATIVES if segment == "cooperative" else COMPANIES,
    }
    if ACTIVITIES[segment]:
        params["activite_principale"] = ACTIVITIES[segment]
    return BASE + "/search?" + urlencode(params)


def lookup_url(siren: str) -> str:
    return BASE + "/search?" + urlencode({"q": siren, "minimal": "true", "include": "siege"})


def has_objection(row: dict) -> bool:
    return row.get("opposition_diffusion_commerciale") is True or row.get("statut_diffusion") == "P"


def parse_company(row: dict) -> Lead | None:
    siren = row.get("siren")
    legal = row.get("nature_juridique")
    activity = row.get("activite_principale")
    actual_name = row.get("nom_raison_sociale") or row.get("nom_complet")
    if (
        not isinstance(siren, str) or not valid_siren(siren)
        or row.get("etat_administratif") != "A" or row.get("statut_diffusion") != "O"
        or row.get("opposition_diffusion_commerciale") is not False
        or not isinstance(activity, str) or not re.fullmatch(r"[0-9]{2}\.[0-9]{2}[A-Z]", activity)
        or not isinstance(actual_name, str)
    ):
        return None
    if legal in COOPERATIVES.split(","):
        segment = "cooperative"
    elif legal in COMPANIES.split(","):
        segment = next((key for key, codes in ACTIVITIES.items() if activity in codes.split(",")), None)
    else:
        return None
    if segment is None:
        return None
    headquarters = row.get("siege") or {}
    if not isinstance(headquarters, dict) or headquarters.get("statut_diffusion_etablissement") != "O":
        return None
    department = headquarters.get("departement") or ""
    if not isinstance(department, str) or not re.fullmatch(r"[0-9A-B]{2,3}", department):
        return None
    updated = row.get("date_mise_a_jour_insee")
    try:
        if not isinstance(updated, str):
            return None
        return Lead(
            key=f"fr:{siren}", name=actual_name, segment=segment, country="FR", source="fr-registry",
            publisher=PUBLISHER, source_url=PORTAL + siren, terms_url=TERMS,
            updated_on=date.fromisoformat(updated[:10]), activity=activity, department=department,
        )
    except ValueError:
        return None
