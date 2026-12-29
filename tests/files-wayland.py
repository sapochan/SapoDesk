"""Wayland isolado com Sway sem saída física. Não usar o socket do desktop."""
from pathlib import Path
import os, sys, subprocess, tempfile, time, json

def source():
    import gi
    gi.require_version('Gtk','3.0')
    from gi.repository import Gtk, Gdk, GLib
    home = Path(os.environ['SAPO_FILES_TEST'])
    assert os.environ['XDG_RUNTIME_DIR']==str(home/'run')
    w = Gtk.Window(title='Origem SapoDesk')
    box = Gtk.EventBox()
    box.add(Gtk.Label(label='Arraste esta amostra temporária'))
    w.add(box)
    def event(kind, c):
        with (home/'source-events').open('a') as f:
            f.write(json.dumps([kind,int(c.get_selected_action())])+'\n')
    def data(widget,c,selection,info,stamp):
        event('data', c)
        if sys.argv[3]=='timeout':time.sleep(10)
        files = json.loads((home/'sample').read_text())
        selection.set_uris([(home/'externa'/f).as_uri() for f in files])
    mode=sys.argv[2]
    actions={'copy':Gdk.DragAction.COPY,'move':Gdk.DragAction.MOVE,
             'both':Gdk.DragAction.COPY|Gdk.DragAction.MOVE}
    box.drag_source_set(Gdk.ModifierType.BUTTON1_MASK,[Gtk.TargetEntry.new('text/uri-list',0,0)], actions[mode])
    box.connect('drag-data-get',data)
    box.connect('drag-data-delete',lambda w,c:event('delete',c))
    box.connect('drag-begin',lambda w,c:event('begin',c))
    box.connect('drag-end',lambda w,c:event('end',c))
    box.connect('drag-failed',lambda w,c,r:event('failed',c))
    w.connect('destroy',Gtk.main_quit)
    GLib.timeout_add_seconds(90,Gtk.main_quit)
    w.show_all()
    Gtk.main()

def trash(action):
    # Sem portal ou GVfs. Recusar inclusive uma pasta de dados ou dispositivo
    # diferente, antes de pedir ao GIO a lixeira da amostra descartável.
    from gi.repository import Gio, GLib
    home = Path(os.environ['SAPO_FILES_TEST']).resolve()
    target = home / 'Acervo' / 'escolha.txt'
    bucket = home / 'Trash'
    if (home.parent != Path(tempfile.gettempdir()) or not home.name.startswith('sapo-files-')
        or (home/'fixture').read_text() != 'R042E' or home != Path(GLib.get_home_dir())
        or home != Path(GLib.get_user_data_dir()) or os.environ['GIO_USE_VFS'] != 'local'
        or os.environ['DBUS_SESSION_BUS_ADDRESS'] != 'unix:path='+str(home/'run/no-bus')
        or target.resolve() != target or bucket.resolve() != bucket
        or home.stat().st_dev != target.parent.stat().st_dev):
        raise RuntimeError('Lixeira de teste não isolada')
    sample = Gio.File.new_for_path(str(target))
    item = bucket / 'files' / target.name
    info = bucket / 'info' / (target.name+'.trashinfo')
    if action == 'trash':
        if bucket.exists() or target.read_bytes() != b'origem do seletor' or target.stat().st_dev != home.stat().st_dev:
            raise RuntimeError('Origem inesperada')
        sample.trash(None)
        assert not target.exists() and item.read_bytes() == b'origem do seletor' and info.is_file()
    else:
        assert item.resolve() == item and item.read_bytes() == b'origem do seletor'
        Gio.File.new_for_path(str(item)).move(sample, Gio.FileCopyFlags.NONE, None, None, None)
        assert target.read_bytes() == b'origem do seletor'
        info.unlink()

def wait_for(fn):
    for _ in range(160):
        if result:=fn():return result
        time.sleep(.05)
    raise RuntimeError('Tempo esgotado aguardando o compositor isolado')

def launcher():
    here=Path(__file__).resolve().parent
    with tempfile.TemporaryDirectory(prefix='sapo-files-') as folder:
        home=Path(folder).resolve()
        runtime=home/'run'
        runtime.mkdir(mode=0o700)
        (home/'fixture').write_text('R042E')
        (home/'config').write_text('output HEADLESS-1 mode 1920x960\nxwayland disable\ndefault_border none\nseat seat0 hide_cursor 0\n')
        env={k:v for k,v in os.environ.items() if k in ['PATH','LANG','TMPDIR','SAPO_FILES_ART','SAPO_FILES_BUILD','SAPO_FILE_VERSION']}
        env.update(HOME=folder,XDG_CONFIG_HOME=folder,XDG_CACHE_HOME=folder,XDG_DATA_HOME=folder,
                   XDG_RUNTIME_DIR=str(runtime),GIO_USE_VFS='local',GSETTINGS_BACKEND='memory',GDK_BACKEND='wayland',
                   WLR_RENDERER='pixman',WLR_BACKENDS='headless',WLR_HEADLESS_OUTPUTS='1',
                   WLR_LIBINPUT_NO_DEVICES='1',SAPO_FILES_TEST=folder,SAPO_PRIVATE_SEAT='yes',
                   GTK_USE_PORTAL='0',DBUS_SESSION_BUS_ADDRESS='unix:path='+str(runtime/'no-bus'))
        subprocess.run(['cc',str(here/'files-wayland-pointer.c'),'-lwayland-client','-o',str(home/'pointer')],env=env,check=True)
        with subprocess.Popen(['sway','-c',str(home/'config')],env=env,stderr=subprocess.DEVNULL) as comp:
            try:
                env['SWAYSOCK']=str(wait_for(lambda:next(runtime.glob('sway-ipc.*.sock'),None)))
                env['WAYLAND_DISPLAY']=wait_for(lambda:next((p.name for p in runtime.glob('wayland-*') if p.is_socket()),None))
                assert str(comp.pid)+'.sock' in env['SWAYSOCK']
                os.mkfifo(home/'gestures',0o600)
                with subprocess.Popen([home/'pointer'],env=env,cwd=home) as pointer:
                    try:
                        def ready():
                            seats=json.loads(subprocess.check_output(['swaymsg','-s',env['SWAYSOCK'],'-r','-t','get_seats'],env=env))
                            return seats[0]['capabilities']&1
                        wait_for(ready)
                        print('Sway virtual com ponteiro privado disponível',flush=True)
                        subprocess.run([here.parent/'node_modules/.bin/electron','--ozone-platform=wayland',here/'electron-files-desktop.cjs','desktop'],env=env,timeout=135,check=True)
                    finally:
                        if pointer.poll() is None:pointer.terminate()
            finally:
                if comp.poll() is None:comp.terminate()
if __name__=='__main__':
    if len(sys.argv)>1 and sys.argv[1]=='source':source()
    elif len(sys.argv)>1 and sys.argv[1] in ('trash','restore'):trash(sys.argv[1])
    else:launcher()
