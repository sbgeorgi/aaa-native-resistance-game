"""Bohios, carved meeting places, fruit stalls, braziers, and the old sun court."""
wood='dda87c'
soil='744c36'
cool='79bdb4'
gold='e9ac52'
ash='493628'


def pot(m,x,y,z,s,c):
    m.loft([(y+h*s,r*s,r*s,z,x) for h,r in [(0,.17),(.08,.215),(.26,.25),(.38,.184),(.42,.105),(.467,.12),(.476,.092),(.12,.093)]],c,n=9)
    m.loft([(y+.291*s,.252*s,.252*s,z,x),(y+.366*s,.213*s,.213*s,z,x)],white,11,n=10)


def post(m,x,y,z,h=2.55,w=.1):
    m.line([(x,y,z),(x,y+h,z)],[w*1.08,w],white,9,n=7)
    for k in [.15,.84]:
        m.loft([(y+h*k,.113*w*10,.113*w*10,z,x),(y+h*k+.17,.113*w*10,.113*w*10,z,x)],white,11,n=7)


def house():
    clear()
    m=Part('Bohio')
    n=16
    def at(i,r,y):
        return V((sin(i*tau/n)*r,y,cos(i*tau/n)*r))
    # Open entrance; the floor and interior have real geometry.
    for i in range(1,n):
        x,_,z=at(i,2.99,0)
        post(m,x,-.48,z,3.25,.118)
        m.line([(x,2.37,z),at(i,.093,5.51)],.087,soil,n=6)
        if i==n-1:break
        for y0,y1,t in [(-1,.39,4),(.39,.68,11),(.68,2.51,12)]:
            m.grid([[at(j,2.947,y) for j in (i,i+1)] for y in (y0,y1)],white,t,tint=lambda u,v:shade('e7bc86' if t==12 else white, .73+v*.12))
        m.line([at(i,2.963,2.04),at(i+1,2.963,2.04)],.058,soil,n=5)
    m.line([at(j,3.005,2.31) for j in range(n+1)],.132,ash,n=6)
    for y,r in [(.008,3.075),(.104,2.956)]:
        m.loft([(y-.19,r,r),(y,r,r),(y,.001,.001)],white,4,n=16)
    for i in range(6):
        a=2.18+i*.59
        rad=3.968-i*.567
        for j in range(4):
            rows=[]
            for v in [0,.43,1]:
                pts=[]
                for k in range(15):
                    d=rad-v*.82+random.uniform(-.06,.055)
                    y=a+.858*v+random.uniform(-.11,.086)*(1-v)
                    pts.append(at(j*4+k*4/14,d,y))
                rows.append(pts)
            m.grid(rows,white,5,tint=lambda u,v:shade('ffddaf',.7+random.uniform(0,.26)))
    for j in range(178):
        r=random.uniform(3.81,4.05)
        y=random.uniform(1.89,2.22)
        a=random.random()*n
        m.grid([[at(a,r,y),at(a+.044,r,y+.045)],[at(a,3.676,2.51),at(a+.056,3.676,2.51)]],'e9c388',12)
    m.loft([(5.47,.41,.41),(5.96,.181,.181),(6.61,.072,.072),(6.64,.001,.001)],white,11)
    for s in [-1,1]:
        m.line([(s*1.07,1.51,2.81),(s*.72,2.32,2.798)],.087,wood,n=6)
        m.grid([[(s*x,y,z) for x in [.761,1.039]] for y,z in [(.41,3.005),(1.28,3.064),(2.28,3.001)]],white,1,flip=s<0)
    m.box((0,.123,.635),(1.656,.038,2.465),white,1)
    m.box((-.641,.141,-1.799),(1.57,.189,.782),white,13)
    m.box((-.638,.295,-1.808),(1.361,.16,.763),white,1)
    pot(m,1.8,.122,-.16,1.44,'bf6334')
    m.finish()
    export('bohio')


def market():
    clear()
    m=Part('Harvest')
    for x in [-1.72,1.72]:
        for z in [-1.28,1.28]:
            post(m,x,-.38,z,3.23,.066)
        for j in [-1,1]:
            m.line([(x,2.631,j*1.43),(x,3.35,0)],.079,ash,n=5)
            m.line([(x,2.56,j*1.28),(-x,2.56,j*1.28)],.083,ash,n=5)
    for s in [-1,1]:
        m.grid([[(.5*i-2,y+.026*cos(11*i)-.126*sin(i*pi/8),z*s) for i in range(9)] for y,z in [(2.216,1.75),(2.68,1.41),(2.93,.747),(3.42,0)]],white,1 if s==1 else 2,flip=s==-1)
        for i in range(12):
            x=i*.327-1.794
            m.grid([[(x,1.934,1.738*s),(x+.004,1.934,1.738*s)],[(x-.143,2.356,1.684*s),(x+.143,2.356,1.684*s)]],cool if i%2 else gold)
    m.box((0,.376,.938),(3.315,.902,.86),white,13)
    m.box((0,.825,.937),(3.421,.103,.934),white,4)
    m.box((0,.753,1.411),(3.18,.316,.041),white,11)
    for x in [-1.04,0,1.04]:
        m.loft([(.866,.249,.249,.923,x),(.992,.387,.36,.923,x),(.986,.354,.328,.923,x),(.904,.133,.133,.923,x)],white,12,n=10)
        for j in range(14):
            a=j*2.417
            r=.077*sqrt(j)
            m.ball((x+sin(a)*r,1.178-r*.56,.929+cos(a)*r),.117,'feb232' if x>0 else 'c04814' if x==0 else '9cab41',n=6,m=4)
    for i,c in enumerate(['e7824b','9d4924','b5844d']):
        pot(m,1.616+.36*i,0,.141*i,1.54-.289*i,c)
    m.finish()
    export('stall')


def courtyard():
    clear()
    m=Part('SunCourt')
    for j in range(5):
        y=j*.86
        r=7.7-j*.86
        for k in range(4):
            a=k*pi/2
            for i in range(5):
                w=r*.4
                pos=local((0,y+.329,0),((i-2)*w,0,r-.502+random.uniform(-.088,.049)),a)
                m.box(pos,(w,1.008,1),random.choice(['c8c1a1','deceb3','d7d6c4','f9f3d7']),6,a)
                m.box(pos+V((0,.409,0)),(w,.21,1.312),'d8cdac',7,a)
        if j==0:m.box((0,-1.29,0),(15.27,2.5,15.27),white,6)
    m.box((0,4.169,0),(8.857,.258,8.86),white,6)
    # Stairs run down the south side. The game samples the same stair profile.
    for i in range(19):
        y=(i+1)*4.30/19
        m.box((0,y-.199,11.91-(i+.5)*.418),(4.022,.398,.514),'eadabb',7)
        for s in [-1,1]:
            m.box((s*2.233,y-.24,11.91-(i+.5)*.418),(.556,1.03,.489),'ebe1c6',6)
    for x in [-2.814,2.814]:
        for z in [-2.8,2.8]:
            for j in range(4):
                m.box((x,4.699+.797*j,z),(.92,.804,.926),white,6,random.uniform(-.087,.053))
            for y in [4.41,5.26,7.39]:
                m.box((x,y,z),(1.192,.31,1.192),white,7)
            m.box((x,6.372,z),(.929,.958,.959),white,10)
    m.box((0,7.731,0),(7.34,.438,7.358),white,6)
    m.box((0,8.16,0),(7.571,.474,7.571),white,11)
    m.box((0,8.471,0),(7.82,.249,7.819),white,7)
    for i in range(3):
        m.box((0,8.806+i*.51,0),(6.845-i*1.046,.542,6.784-i*1.183),white,6)
    m.box((0,10.697,-.31),(2.37,1.669,1.93),'f5e5b8',10)
    m.box((0,4.566,-.9),(3.271,.537,2.526),white,6)
    m.box((0,4.94,-.9),(3.11,.266,2.351),white,11)
    m.box((0,6.201,-1.487),(2.366,2.411,.752),white,10)
    m.torus((0,6.205,-1.067),1.069,.055,'f3b55d',n=24)
    for s in [-1,1]:
        m.box((s*1.897,5.224,-1.487),(.822,1.881,1.513),white,6)
        m.box((s*1.897,6.23,-1.487),(.986,.245,1.594),white,7)
    m.finish()
    export('temple')


def accessories():
    clear()
    m=Part('Column')
    for j in range(4):
        m.box((0,.55+j*.86,0),(.98,.88,1),white,6,j*.024)
    for j in [0,2.86,3.48]:
        m.box((0,j,0),(1.33,.38,1.32),white,7)
    m.box((0,2.411,0),(1.051,.986,1.044),'ffd48d',10)
    m.box((0,1.076,0),(1.09,.52,1.11),white,11)
    m.finish()
    export('column')
    clear()
    m=Part('Fire')
    for i in range(11):
        a=tau*i/11
        m.ball((sin(a)*.714,.11,cos(a)*.714),(.269,.24,.211),white,7,8,5)
        m.line([(.513*sin(a),.109,.513*cos(a)),(-.126*sin(a),.62,-.126*cos(a))],.092,ash,n=6)
    m.ball((0,.17,0),(.546,.121,.546),'ed5b17',n=9,m=5)
    m.finish()
    export('fire')
    clear()
    m=Part('Landing')
    # Deck extends along positive local X and sits .8 meters above the water.
    for i in range(13):
        u=(i+.5)*16/13
        m.box((u,.691,random.uniform(-.07,.07)),(1.221,.194,3.154),white,13,random.uniform(-.015,.015))
    for i in range(6):
        for s in [-1,1]:
            x=i*3.127+.16
            y=random.uniform(1.23,1.738)
            m.line([(x,-3,s*1.472),(x,y,s*1.472)],.153,white,9,8)
            m.ball((x,y,s*1.472),(.153,.023,.153),wood,n=8,m=4)
            m.line([(x,1.029,s*1.472),(x,1.205,s*1.472)],.172,gold,n=8)
            if i<4:
                m.line([(x,1.165,1.472*s),(x+1.562,.98,1.472*s),(x+3.127,1.165,1.472*s)],.041,wood,n=4)
    m.finish()
    export('pier')

house()
market()
courtyard()
accessories()