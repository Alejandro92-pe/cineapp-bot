def _fill(system, titles, sent):
    rows = system.supabase_service.rows
    rows["contenido"][:] = [{"id": i, "titulo": f"T{i}", "tipo": "pelicula", "año": year, "disponible": True} for i, year in titles]
    rows["publicaciones_canal"][:] = [{"id": n, "contenido_id": i} for n, i in enumerate(sent, 1)]
    return rows


def test_channel_gets_the_newest_title_not_sent_yet(system):
    _fill(system, [(1, 2020), (2, 2026), (3, 2025)], sent=[2])
    assert system.obtener_siguiente_contenido_a_publicar()["id"] == 3


def test_channel_never_repeats_with_more_than_a_thousand_sent(system):
    # Supabase returns 1000 rows per request; the title sent in row 2501 must still count as sent.
    _fill(system, [(i, 2000) for i in range(1, 2503)], sent=range(2502, 1, -1))
    assert system.obtener_siguiente_contenido_a_publicar()["id"] == 1


def test_channel_starts_over_once_everything_was_sent(system):
    rows = _fill(system, [(1, 2020), (2, 2026)], sent=[1, 2])
    assert system.obtener_siguiente_contenido_a_publicar()["id"] == 2
    assert rows["publicaciones_canal"] == []


def test_channel_with_empty_catalogue(system):
    _fill(system, [], sent=[])
    assert system.obtener_siguiente_contenido_a_publicar() is None
