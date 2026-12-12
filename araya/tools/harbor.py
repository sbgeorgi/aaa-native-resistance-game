"""Galleon, dugout, settlement architecture and an old coastal observatory."""
ivory, timber, oak, charcoal = 'f6e0bd', 'cd8959', 'e39556', '482d25'


def rope(a, b, radius=.016, sag=0, tint='51372a'):
    if sag:
        path = [Vector(a).lerp(Vector(b), k/7)-Vector((0,0,sin(pi*k/7)*sag)) for k in range(8)]
        cord(path, radius, tint, n=4)
    else:
        line(a,b,radius,radius,tint,n=4,caps=False)


def flag(x, y, z, size, mat=HIDE):
    grid(lambda u,v:(x+.136*sin(u*8), y-u*size, z+size*(.4*(v-1)+.069*sin(9*u)+.16*u+.1*u*u*abs(v-.5))), 11,3,'bd2514' if mat==HIDE else 'ffffff',mat)


def galleon():
    part('galleon')
    def section(t):
        return 2.52*(1-.16*t*t-.195*t**4-.619*max(t,0)**3), 2.12+.39*t*t+.5*max(0,-t)**5
    def hull(u,v):
        t=2*u-1
        w,z=section(t)
        r=[.3,.77,.93,1,1,.993,.95][round(v*6)]
        return (s*r*w,t*(7.6+v*.86),-1.95+(z+1.95)*v)
    def rail(t,s):
        w,z=section(t)
        return Vector((s*w*.95,t*8.46,z))
    for s in [-1,1]:
        grid(hull,28,6,lambda u,v: color('ad7852' if v<.7 else 'd4a477',.6+v*.4),WOOD,True,s<0)
        for i in range(5):
            cord([hull(j/28,(i+8)/12) for j in range(29)], .046 if i<4 else .093, [charcoal,'ab7342','461f12','e9b454',charcoal][i],n=5)
        p=[rail(j/14,s) for j in range(-14,15)]
        for a in p:
            line(a,a+Vector((0,0,.56)),.05,.045,timber,WOOD,5)
        for j in [1,2]:
            cord([v+Vector((0,0,.28*j)) for v in p], .044, gold if j==2 else '823825', n=5)
        for i in range(-5,6):
            t=i/7.95
            w,z=section(t)
            box((s*(w+.02),t*8.1,1.319+.21*t*t),(.071,.59,.47),'ad834e',rot=(0,0,s*t*.23))
            box((s*(w+.063),t*8.1,1.319+.21*t*t),(.095,.45,.39),'21181b',rot=(0,0,s*t*.23))
    grid(lambda u,v:rail(v*2-1,u*2-1),1,28, 'ffe0b0', WOOD)
    for i in range(-6,7):
        cord([(rail(j/14,i/7)+Vector((0,0,.008))) for j in range(-14,15)], .012, '482515', n=4)
    for i in [-1,1]:
        grid(lambda u,v: Vector(hull(0 if i<0 else 1,v))*Vector((2*u-1,1,1)),1,6,timber,WOOD)
    line((0,6,2.3), (0,12.8,4), .145,.067,timber,WOOD)
    rope((0,12.5,3.89),(0,8.34,.86), .023)
    for i in [-1,1]:
        rope((0,12.5,3.89),(.97*i,7.43,2.19), .023)
    # Raised stern, transom gallery and gilded window frames.
    box((0,-6.334,2.918),(3.54,3.93,2),'b4703c',WOOD,bevel=.11)
    for i in range(3):
        box((0,-6.341,2.97+i*.481),(3.63,4.08,.085),'f3ad58',bevel=.031)
    for i in range(-5,6):
        box((i*.329,-6.327,3.992),(.325,4.012,.063),color('ecba84',.89+.068*sin(i*3.85)),WOOD)
    # Brass-bound helm, handrails and the coiled line on the raised deck.
    line((.789,-5.86,3.998),(.789,-5.86,4.892),.116,.09,'ba7241',WOOD,9)
    line((.789,-6.048,4.892),(.789,-5.673,4.892),.104,.089,gold,HIDE,9)
    wheel=lambda a,r:(.789+cos(a)*r,-5.99,4.892+sin(a)*r)
    cord([wheel(k*tau/28,.429) for k in range(29)],.043,'cb8646',HIDE)
    for k in range(10):
        line(wheel(0,0),wheel(k*tau/10,.57),.032,.022,bronze,n=6)
        ball(wheel(k*tau/10,.585),(.028,.03,.028),gold,n=5,h=3)
    cord([(-1.14+(.163+k*.0041)*cos(k*.64),-5.525+(.163+k*.0041)*sin(k*.64),4.056) for k in range(58)],.022,'d5b27f',n=4)
    for k in range(-3,4):
        box((k*.476,-8.381,2.02),(.437,.153,1.771),'c18340',WOOD,(.476,0,0))
        box((k*.476,-8.416,3.429),(.43,.09,.705),'ffca74')
        box((k*.476,-8.482,3.429),(.366,.084,.561),'234142')
        box((k*.476,-8.53,3.429),(.039,.027,.604),gold)
        box((k*.476,-8.53,3.429),(.389,.027,.042),gold)
    for s in [-1,1]:
        for k in range(6):
            box((s*1.79,-7.93+k*.557,3.429),(.094,.423,.696),gold)
            box((s*1.845,-7.93+k*.557,3.429),(.047,.344,.573),'283839')
            box((s*1.799,-7.93+k*.557,4.241),(.079,.123,.659),bronze)
        box((s*1.799,-6.335,4.556),(.12,4,.106),gold)
    box((0,-8.31,4.41),(3.66,.172,.85),'983a1f',WOOD)
    box((0,-8.31,4.82),(3.66,.172,.092),gold)
    for k in range(-5,6):
        box((k*.322,-8.41,4.389),(.201,.051,.201),gold,rot=(0,pi/4,0))
    line((0,-8.314,4.576),(0,-8.314,6.657),.057,.041,timber,WOOD)
    flag(0,-8.314,6.65,2.18)
    for i in range(7):
        box((.8,-2.35-i*.3,2.34+i*.241),(1.34,.324,.185),'ad805b',WOOD)
    # Billowed sail panels, red crosses, rigging and pennants.
    for y, h, w, base, skew in [(-5.4,12.1,4.8,5.29,.46),(-.71,16.84,8.22,4.46,.55),(4.66,13.68,6.6,3.99,.38)]:
        mid=base+(h-base)*.54
        line((0,y,2),(0,y,h),.179,.071,'ddad79',WOOD,10)
        for z,lo,width,mt in [(mid,base,w,SAIL),(h-1.042,mid+.12,w*.733,CROSS)]:
            def panel(u,v):
                r=(u-.5)*width*(1-v*.101)
                bow=sin(pi*v)*.85*sin(pi*u)+.084*sin(13*pi*u)*sin(pi*v)
                return (r*cos(skew)-sin(skew)*bow,y+r*sin(skew)+cos(skew)*bow,lo+(z-lo)*v+(.35-.58*v)*sin(pi*u))
            grid(panel,20,9,lambda u,v:color('fffff2',.925+.05*cos(13*pi*u)+.035*v),mt)
            line(panel(-.109,1),panel(1.109,1),.085,.085,timber,WOOD)
            cord([panel(j/18,.002) for j in range(19)],.029,'9e7041',n=4)
            for s in [-1,1]:
                end=panel(.5+s*.5,0)
                rope(end,(s*1.9,y-1.69,2.368),.018)
                rope(panel(.5+s*.586,1),(0,y,h if z>mid else mid+.89),.014)
            for k in range(1,6):
                cord([panel(k/6, j/6) for j in range(7)], .012, 'd3b586', n=4)
        line((0,y,mid+.19),(0,y,mid+.701),.341,.721,timber,WOOD,12)
        line((0,y,mid+.7),(0,y,mid+.82),.739,.739,'432215',n=12)
        for s in [-1,1]:
            for x in range(4):
                rope((s*2.12,y-1.638+x*.41,2.65),(0,y,mid+.709),.015)
            for j in range(1,12):
                a=j/13
                rope((s*2.12*(1-a),y-1.638*(1-a),2.65+(mid-1.94)*a),(s*2.12*(1-a),y-.408*(1-a),2.65+(mid-1.94)*a),.012)
        flag(0,y,h,1.95)
    rope((0,12.61,3.932),(0,4.66,13.1),.026,.26)
    rope((0,4.66,13.1),(0,-.71,16.8),.026,.36)
    rope((0,-.71,16.8),(0,-5.4,12.1),.027,.32)
    rope((0,-5.4,12.1),(0,-8.331,5.021),.021,.19)


def canoe():
    part('canoe')
    for s in [-1,1]:
        for layer in [0,1]:
            def flank(u,v):
                t=u*2-1
                return (s*(.323+.281*v**.5-.061*layer)*(1-.97*t**4),2.996*t,-.31+.606*v+.479*t**6)
            grid(flank,20,5, 'fff6df' if layer else 'e4aa74', WOOD)
        for j in range(3):
            cord([flank(i/20,1-j*.155) for i in range(21)],.043,[gold,scarlet,'371b14'][j],n=6)
        line((0,2.853*s,.28),(0,3.161*s,.887),.106,.04,'ba7f4b',WOOD)
    grid(lambda u,v: ((v-.5)*.997*(1-.97*(2*u-1)**4), (u-.5)*5.992,.112+.269*(u*2-1)**6),20,1,'c69e81',WOOD)
    for j in range(11):
        y=j*.421-2.105
        r=.48*(1-.97*(y/3)**4)
        line((-r,y,.156),(r,y,.156),.019,.018,'703221',n=5)
    for i in [-1,0,1]:
        box((0,i*1.628,.196),(.99,.287,.074),'e5ad71',WOOD)
        box((0,i*1.628,.24),(.73,.287,.022),'ffffff',TEXTILE)


def homes():
    part('bohio')
    lathe([(-1.07,2.879,2.879),(.027,2.879,2.879)], 'daaa70', WOOD, 25, smooth=False)
    for i in range(25):
        a=tau*i/25
        if abs(a-pi/2)<.32:
            continue
        x,y=2.649*cos(a),2.649*sin(a)
        z=1.037 if i in [0,12,18,19] else 2.245
        box((x,y,z/2),(.123,.705,z), color('f2bc82',rand(.79,1)),WOOD,(0,0,a))
        if z<2:
            box((x,y,2.024),(.14,.74,.458), 'b49271',WOOD,(0,0,a))
        line((x,y,-.566),(x,y,2.396),.068,.074,'cda788',WOOD,6)
    for i in range(12):
        a=tau*i/12+pi/12
        x,y=3.033*cos(a),3.033*sin(a)
        line((x,y,-.89),(x,y,2.481),.094,.103,timber,WOOD,7)
        for z in [.646,1.91]:
            line((x,y,z),(x,y,z+.078),.11,.11,'c89b65',HIDE,6)
        line((0,0,4.819),(x,y,2.125),.066,.075,'a16941',WOOD,6)
    for k in range(3):
        r, h=3.584-k*1.016,2.106+k*1.043
        top=max(.124,r-1.33)
        for i in range(7-k*2):
            def thatch(u,v):
                a=tau*(i+u)/(7-k*2)
                d=r+(top-r)*v-.086*sin(v*pi)
                return (d*cos(a),d*sin(a), h+v*1.383+.046*sin(19*a)+.028*cos(38*a))
            grid(thatch,16,4,lambda u,v:color('fbe7bf',.825+.173*sin(v*4)),STRAW)
            for j in range(13):
                def fringe(u,v):
                    a=tau*(i+(j+u)/13)/(7-k*2)
                    d=r+.035-v*.274
                    return d*cos(a),d*sin(a),h-.087+.417*v+.048*sin(47*a)
                grid(fringe,2,1, color('e0cd9b',rand(.68,1)), STRAW)
    line((0,0,5.401),(0,0,5.896),.176,.1,timber,WOOD)
    flag(0,0,5.855,1.353,TEXTILE)
    for s in [-1,1]:
        grid(lambda u,v: (s*(.658+u*.397+.26*(1-v)), 2.67+.082*cos(8*u), 1.645*v+.421), 7,3,'ffffff', TEXTILE)
    box((0,0,.054),(2.556,2.587,.032),'f5dcbc', TEXTILE)
    box((0,-1.725,.331),(2.39,.754,.578),timber,WOOD)
    box((0,-1.725,.65),(2.448,.826,.057),'ffeed3',STRAW)
    part('pier')
    for i in range(33):
        box((rand(-.072,.072),i*.355,rand(-.018,.019)),(rand(2.831,3.135),.342,.15),color('ffe6ca',rand(.7,1)),WOOD,(0,0,rand(-.02,.02)))
    for s in [-1,1]:
        box((s,5.635,-.161),(.18,11.589,.194),timber,WOOD)
        for i in range(5):
            x,y=s*1.338,2.816*i
            line((x,y,-3),(x,y,.744),.155,.139,'c49b83',WOOD,9)
            line((x,y,.562),(x,y,.696),.147,.147,'d3ac74',HIDE,9)
            if 0<i<4:rope((x,y,.634),(x,y-2.816,.634),.031,.26,'bc9158')
    part('pots')
    for j in range(3):
        x,y=[(.32,.16),(-.132,-.192),(-.28,.289)][j]
        h=rand(.55,.86)
        lathe([(-.128,.126,.126,y,x),(.031,.143,.143,y,x),(.304,.212,.212,y,x),
               (h*.778,.181,.181,y,x),(h*.898,.085,.085,y,x),(h,.105,.105,y,x)], ['d07843','a54825','c1774b'][j],HIDE,10,caps=False)
        line((x,y,h*.698),(x,y,h*.786),.2,.188,'ffefc2',TEXTILE,10)
        line((x,y,h),(x,y,h+.033),.111,.11,'753821',HIDE,10,False)
        line((x,y,h-.035),(x,y,h-.031),.098,.098,'281c17',n=10)
    part('brazier')
    for j in range(3):
        a=tau*j/3
        line((.287*cos(a),.287*sin(a),-.265),(-.246*cos(a),-.246*sin(a),1.177),.064,.052,timber,WOOD)
    lathe([(.93,.103,.103),(1.117,.309,.309),(1.191,.314,.314)],'5e4029',HIDE,10)
    lathe([(1.139,.313,.313),(1.172,.319,.319)],gold)
    part('pennant')
    line((0,0,-.57),(0,0,4.445),.088,.048,timber,WOOD)
    line((0,0,4.165),(1.32,0,4.165),.054,.037,timber,WOOD)
    grid(lambda u,v:(.136+u*1.08,.106*sin(tau*u+.7*v),1.199+v*2.973-.373*(1-v)*sin(u*pi)),9,8,'ffffff',TEXTILE)
    ball((0,0,4.51),(.124,.123,.187),gold,n=8,h=4)
    part('weaver')
    for x in [-1.66,1.66]:
        for y in [-.95,.95]:
            line((x,y,-1.14),(x,y,2.94+.332*y),.087,.056,'e7b287',WOOD)
            line((x,y,2.642+.332*y),(x,y,2.756+.332*y),.081,.076,'c58840',HIDE)
    for j in [-1,0,1]:
        def canopy(u,v):
            return ((u-.5)*1.239+1.23*j,v*2.537-1.268,2.66+.835*(v-.5)-.249*sin(pi*v)-.102*sin(pi*u))
        grid(canopy,6,8,'ffffff',[TEXTILE,SAIL,JADE][j+1])
        for u in [0,1]:
            line(canopy(u,0),canopy(u,1),.047,.043,timber,WOOD,7)
        grid(lambda u,v:(canopy(u,1)[0],1.268,canopy(u,1)[2]-.304*(1-v)),6,1,'ffffff',TEXTILE)
    for k in [-1,1]:
        box((k*1.16,0,.252),(.49,1.065,.496),timber,WOOD)
    box((0,0,.518),(3.092,1.16,.194),'d8b881',WOOD)
    for i in range(5):
        line((i*.559-1.11,.41,.775),(i*.559-1.11,-.44,.775),.185,.183,'fff1d3',JADE if i%2 else TEXTILE,9)


def sanctum():
    part('temple')
    for i in range(5):
        x=13.91-i*.854
        y=11.884-i*.854
        box((0,0,i*.69-.43),(x,y,2.092), 'ebdbb6', STONE, bevel=.169)
        box((0,0,i*.69+.601),(x+.14,y+.14,.165), 'b3a188', ROCK, bevel=.072)
        for side in [-1,1]:
            for j in range(6):
                col = color('dfdac3',rand(.76,1))
                box(((j-2.5)*x/6,side*y*.5,i*.69+.271),(x/6-.017,.192,.521),col,STONE,bevel=.039)
                box((side*x*.5,(j-2.5)*y/6,i*.69+.271),(.192,y/6-.017,.526),col,STONE,bevel=.041)
    for i in range(16):
        for j in range(-1,2):
            box((j*1.136,8.85-.326*i,(i+1)*.215-.189),(1.135,.367,.378),color('e7e2c9',rand(.74,1)),ROCK,bevel=.023)
    for s in [-1,1]:
        box((s*1.945,6.293,1.612),(.491,6.27,.807),'f3e7c8',STONE,(-.603,0,0),.141)
        for y in [-2.547,1.465]:
            x=s*3.372
            for j in range(4):
                box((x,y,3.847+j*.831),(1.3,1.3,.868),color('eee5cb',rand(.85,1)),STONE,(0,0,rand(-.04,.04)),.122)
            for z in [3.581,6.773]:
                box((x,y,z),(1.64,1.64,.341),'d2c6a1',ROCK,bevel=.112)
            for z in [4.46,5.955]:
                box((x,y+.683,z),(1.179,.183,1.156),'fdeaca',JAGUAR if z>5 else RELIEF,bevel=.056)
        box((s*3.372,-.525,7.055),(1.79,6.046,.763),'d9d1b2',STONE,bevel=.17)
    for y in [-2.547,1.465]:
        box((0,y,7.132),(8.678,1.703,.892),'dad3bd',STONE,bevel=.171)
        box((0,y,7.705),(9.216,1.929,.285),'b7c494',ROCK,bevel=.118)
        for j in range(-4,5):
            box((j*.902,y+.855,7.137),(.904,.145,.889),'f6e1b8',RELIEF,bevel=.033)
    for s in [-1,1]:
        for j in range(6):
            x=s*rand(2.51,4.37)
            ropepath=[(x+.139*sin(k*.79+j),2.548,7.868-k*(.123+j*.078)) for k in range(8)]
            cord(ropepath,.024,'46501c',n=4,taper=.54)
            for k,p in enumerate(ropepath):
                a=1 if k%2==0 else -1
                v=rand(.16,.311)
                grid(lambda u,w:(p[0]+a*w*v, p[1]+(u-.5)*.212+w*.15, p[2]-v*w+sin(w*pi)*.119+(u-.5)*.16*(1-w)),1,3, pick(['477527','7a9836','49621a']),HIDE)
    part('pillar')
    for i in range(5):
        r=1.146 if i==0 or i==4 else 1
        box((0,0,.746*i-.422),(r,r,.773),color('eddfc4',rand(.83,1)),JAGUAR if i==4 else RELIEF if i==2 else STONE,(0,0,rand(-.09,.09)),.051)
    box((0,0,3.047),(1.25,1.25,.235),'aeae92',ROCK,bevel=.031)
    part('altar')
    for i in range(3):
        box((0,0,.112+i*.176),(1.65-.239*i,1.32-.184*i,.216),'d3cba6',STONE,bevel=.073)
    box((0,0,.73),(.617,.637,.554),'ad8672',RELIEF,bevel=.051)
    for j in [-1,1]:
        for i,(r,c) in enumerate([(.951,'634123'),(.883,'d7a244'),(.793,'514331'),(.56,'d4a137'),(.49,'1e493d'),(.321,'edae39'),(.17,blue)]):
            a=(i*.017+.092)*j
            line((0,a,1.73),(0,a+.021*j,1.73),r,r,c,HIDE,n=28)
        for i in range(20):
            a=tau*i/20
            box((.671*sin(a),j*.153,1.73+.671*cos(a)),(.118,.064,.145),gold,rot=(0,a,0))
        for i in range(8):
            a=tau*i/8
            box((.409*sin(a),j*.179,1.73+.409*cos(a)),(.097,.066,.094),blue,rot=(0,a+.785,0))


galleon()
canoe()
homes()
sanctum()