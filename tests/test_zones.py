from gexlab.core.zones import cluster_key_zones


def test_cluster_key_zones_groups_nearby_and_classifies():
    sigma_day = 200.0  # threshold = 0.15 * 200 = 30 pts; test tol = 10 pts
    spot = 21200.0
    levels = {
        "CW 14d": 21500.0,
        "CW 0DTE": 21515.0,      # within 30 pts -> clustered with CW 14d
        "Gamma Flip": 21205.0,   # within 10 pts of spot -> NO_PRECO / testando
        "PW 0DTE": 21000.0,
        "PW 14d": 20800.0,
    }
    zones = cluster_key_zones(levels, spot, sigma_day, session_low=21150.0, session_high=21260.0)
    assert len(zones["NO_PRECO"]) == 1
    assert zones["NO_PRECO"][0]["status"] == "testando"
    assert len(zones["ACIMA"]) == 1
    assert zones["ACIMA"][0]["score"] == 4.5
    assert zones["ACIMA"][0]["status"] == "intacta"
    assert len(zones["ABAIXO"]) == 2
