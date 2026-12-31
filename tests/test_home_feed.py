"""One home for every screen: varied, stable during the day and without repeats."""
from conftest import send
from services.home import DAY, HERO, LIMA_OFFSET, LOGOS, TOP, Home, choose, lima_day
from services.popularity import Popularity

KINDS = ['pelicula', 'pelicula', 'serie', 'anime']
GENRES = ['Acción, Drama', 'Terror', 'Comedia, Familia', 'Romance', 'Ciencia ficción', 'Crimen, Misterio', 'Documental', 'Aventura, Animación']


def catalogue(system, count=400):
    rows = system.supabase_service.rows['contenido']
    sample = dict(rows[0])
    rows[:] = [{**sample, 'id': i, 'titulo': f'Título {i}', 'tipo': KINDS[i % 4], 'genero': GENRES[i % 8],
                'año': 1980+i % 46, 'rating': 5+(i*7 % 45)/10, 'tmdb_id': i,
                'imagen_url': f'https://image.tmdb.org/t/p/w500/p{i}.jpg', 'backdrop_url': f'https://image.tmdb.org/t/p/w780/b{i}.jpg',
                'trailer_url': 'https://youtu.be/abcdefghijk' if i % 3 == 0 else ''} for i in range(1, count+1)]
    return rows


def home(system, day=1000, **options):
    return Home(system.catalog_job_store, system.supabase_service, lambda: day*DAY+LIMA_OFFSET+60, **options)


def shown(data):
    return [r['id'] for r in data['hero']+data['banners']+data['top10']['items']+[i for row in data['rows'] for i in row['items']]]


def test_no_title_repeats_anywhere_and_rows_are_varied(system):
    catalogue(system)
    data = home(system).get()
    ids = shown(data)
    assert len(ids) == len(set(ids)) > 80
    assert len(data['hero']) == HERO and {'pelicula', 'serie', 'anime'} <= {r['tipo'] for r in data['hero']}
    assert len(data['top10']['items']) == TOP
    assert data['rows'][0]['key'] == 'nuevos' and len({r['key'] for r in data['rows']}) == len(data['rows']) >= 6
    assert {r['layout'] for r in data['rows']} == {'wide', 'poster'}
    assert len(data['genres']) > 3


def test_plan_survives_restart_and_imports_and_changes_next_day(system):
    rows = catalogue(system)
    first = home(system).get()
    rows.extend([{**rows[0], 'id': i, 'titulo': f'Nuevo {i}'} for i in range(900, 930)])
    again = home(system).get()
    assert [r['id'] for r in again['hero']] == [r['id'] for r in first['hero']]
    assert again['rows'][0]['items'][0]['id'] >= 900 and len(shown(again)) == len(set(shown(again)))
    plans = [choose(rows, day) for day in (1000, 1001)]
    assert plans[0]['hero'] != plans[1]['hero']
    assert [r['key'] for r in plans[0]['rows']] != [r['key'] for r in plans[1]['rows']]


def test_yesterday_is_shown_while_the_new_day_is_prepared(system, monkeypatch):
    catalogue(system)
    before = home(system).get()
    started = []
    monkeypatch.setattr('services.home.threading.Thread', lambda target, daemon: type('T', (), {'start': lambda self: started.append(target)})())
    tomorrow = home(system, 1001)
    assert [r['id'] for r in tomorrow.get()['hero']] == [r['id'] for r in before['hero']]
    started[0]()
    assert [r['id'] for r in home(system, 1001).get()['hero']] != [r['id'] for r in before['hero']]


def test_hidden_titles_leave_and_public_fields_exclude_links(client, system):
    rows = catalogue(system)
    rows[0]['descarga'] = 'https://private.test/file'
    result = send(client, '/api/inicio', method='GET')
    assert result.status_code == 200
    assert 'private.test' not in result.get_data(as_text=True) and '"descarga"' not in result.get_data(as_text=True)
    hidden = result.json['hero'][0]['id']
    next(r for r in rows if r['id'] == hidden)['disponible'] = False
    fresh = Home(system.catalog_job_store, system.supabase_service).get()
    assert hidden not in shown(fresh)


def test_community_ranking_leads_the_top_and_is_filled_to_ten(system):
    rows = catalogue(system)
    account = system.security_store.create_account('Ana', 'ana@example.test', 'x')
    popularity = Popularity(system.catalog_job_store)
    planned = home(system).get()
    popular = planned['rows'][1]['items'][0]['id']  # Already in a row: it moves, never repeats.
    popularity.record(account['id'], popular)
    data = home(system).get()
    assert data['top10']['items'][0]['id'] == popular and len(data['top10']['items']) == TOP
    assert data['top10']['title'] == 'Top 10 en Qué Hay'
    assert shown(data).count(popular) == 1 and len(rows) == 400


def test_empty_or_small_catalogue_and_failed_refresh(system, monkeypatch):
    rows = catalogue(system, 3)
    assert len(home(system).get()['hero']) == 3
    sample = dict(rows[0])
    rows.clear()
    assert home(system, 2000).get()['hero'] == []
    rows.append(sample)
    catalogue(system, 30)
    good = home(system, 3000)
    answer = good.get()
    good._answer = (0, answer)
    monkeypatch.setattr(good, 'compose', lambda: (_ for _ in ()).throw(RuntimeError('offline')))
    assert good.get() is answer


def test_logos_are_fetched_by_the_cron_only_and_reach_the_hero(system):
    catalogue(system)
    asked = []

    class TMDB:
        def title_logo(self, media, tmdb):
            asked.append((media, tmdb))
            return f'https://image.tmdb.org/t/p/w500/logo{tmdb}.png'
    feed = home(system)
    assert all(r['logo_url'] is None for r in feed.get()['hero']) and not asked
    while 'checked' in feed.refresh_logos(TMDB(), limit=3):
        pass
    assert len(asked) == len(set(asked)) == HERO+2 and {m for m, _ in asked} <= {'movie', 'tv'}
    assert all(r['logo_url'] for r in home(system).get()['hero'])
    assert feed._stored(LOGOS) and lima_day(LIMA_OFFSET) == 0


def test_title_logo_prefers_spanish_and_rejects_unusable_files():
    from providers.tmdb import TMDBClient
    client = TMDBClient('key')
    client.get = lambda path, params=None: {'logos': [
        {'file_path': '/en.png', 'iso_639_1': 'en', 'aspect_ratio': 3, 'vote_average': 9},
        {'file_path': '/es.svg', 'iso_639_1': 'es', 'aspect_ratio': 3}, {'file_path': '/tall.png', 'iso_639_1': 'es', 'aspect_ratio': .6},
        {'file_path': '/es.png', 'iso_639_1': 'es', 'aspect_ratio': 2.4, 'vote_average': 1}]}
    assert client.title_logo('movie', 5).endswith('/w500/es.png')
    client.get = lambda path, params=None: {'logos': []}
    assert client.title_logo('tv', 5) == ''
