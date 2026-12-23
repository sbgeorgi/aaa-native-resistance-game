import os, os.path, sys
from os.path import join, basename, dirname
p = 'C:/a/b.c/file.tar.gz'
print(basename(p), dirname(p), os.path.splitext(p), os.path.splitext('noext'), os.path.splitext('.bashrc'), os.path.split(p), basename('a/'), dirname('x'), os.path.isabs('C:/x'), os.path.exists('/no/such/x'), os.path.isfile('/no'), os.path.isdir('.'))
print(join('a', 'b').replace('\\', '/'), join('a/', 'b'), join('a', '/b'), join('a', ''). replace('\\', '/'), os.path.normpath('a/./b/../c').replace('\\', '/'), os.environ.get('NO_SUCH_VAR_X', 'dflt'), os.getenv('NO_SUCH_VAR_X'), os.sep in '/\\', sys.maxsize, type(sys.argv).__name__, len(sys.argv))
here = os.path.dirname(os.path.abspath(__file__)); print(basename(here), basename(__file__), os.path.exists(__file__), __name__, 'os_path.py' in os.listdir(here))
with open(__file__, encoding='utf-8') as f: first = f.readline(); rest = f.read(); print(repr(first), len(rest) > 100, f.closed)
print(f.closed, sum(1 for _ in open(__file__)) > 5)
