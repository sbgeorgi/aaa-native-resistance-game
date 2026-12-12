"""Amana, the shore defenders and the expedition. Separate joint pivots for runtime posing."""
gold='ffd290'
turquoise='32b9ad'
hair='211a21'
red='ad2821'
brown='543328'
cloth='f8ead5'
dark='37222a'
metal='b4bbbf'


def at(y,rx,rz,dx=0,dz=0):
    return (y,rx,rz,dz,dx)


def make_head(m,skin,hero,spaniard):
    n=24 if hero else 11
    m.loft([(1.48,.025,.032,-.056),(1.493,.045,.051,-.039),(1.526,.073,.077,-.02),
            (1.56,.083,.09,-.011),(1.598,.088,.096,-.007),(1.611,.086,.091,-.003),
            (1.635,.087,.101,-.002),(1.676,.082,.085),(1.71,.061,.067),(1.73,.003,.003)],skin,n=n,
            tint=lambda u,v:shade(skin,.80+.22*sin(v*pi)))
    m.loft([(1.55,.008,.006,-.103),(1.555,.017,.01,-.106),(1.563,.013,.014,-.113),
            (1.59,.009,.012,-.097),(1.631,.011,.008,-.096)],skin,n=9)
    m.ball((0,1.529,-.098),(.024,.006,.004),'853939',n=10,m=4)
    for s in (-1,1):
        m.ball((s*.085,1.577,0),(.012,.023,.017),skin,n=8,m=4)
        if not spaniard:
            m.ball((s*.1,1.548,0),(.006,.024,.024),turquoise,n=10,m=6)
            if hero:
                m.torus((s*.101,1.548,0),.024,.003,gold,n=14,m=4,a=pi/2)
                m.ball((s*.106,1.548,0),.008,gold,n=6,m=4)
                for j in [-1,0,1]:
                    m.line([(s*.103,1.528,j*.013),(s*.105,1.51+.008*abs(j),j*.013)],[.002,.004],gold,n=5)
        def cheek(x,y,d=0):
            return (s*x,y,-.008-.097*sqrt(max(0,1-(x/.089)**2))-d)
        if hero:
            m.grid([[cheek(x,ht+shift,.002) for x,shift in [(.006,-.004),(.026,0),(.04,.002),(.065,.008),(.08,.018),(.088,.023)]] for ht in [1.574,1.611]],'bb3321',flip=s==1)
        m.ball((s*.036,1.596,-.096),(.017,.005,.004),'dec7aa',n=8,m=4,a=s*-.42)
        m.ball((s*.035,1.596,-.099),(.006,.006,.003),'231518',n=8,m=4)
        m.line([cheek(.014,1.614,.004),cheek(.042,1.621,.005),cheek(.066,1.615,.005)],[.003,.005,.001],hair,n=5)
        m.line([cheek(.017,1.595,.003),cheek(.036,1.6,.006),cheek(.059,1.6,.005)],[.001,.0025,.001],hair,n=5)
    if spaniard:
        m.loft([(1.439,.014,.022,-.061),(1.495,.069,.063,-.037),(1.536,.08,.08,-.023),(1.568,.092,.075,-.005)],'412a21',n=12)
        m.loft([(1.638,.099,.116),(1.69,.105,.123),(1.749,.074,.104),(1.79,.013,.091),(1.816,.005,.003,.035)],metal,14,18)
        m.line([(0,1.665,-.123),(0,1.764,-.11),(0,1.823,.05),(0,1.79,.104),(0,1.661,.131)],[.005,.009,.014,.009,.006],gold,n=6)
        ring=[]
        for r in [1,1.22,1.55,1.61]:
            ring.append([(sin(a)*r*.10,1.647+(r-1)*(.13*abs(cos(a))**4-.055),cos(a)*r*.125) for a in [i*pi/12 for i in range(25)]])
        m.grid(ring,metal,14,flip=True)
        m.line(ring[-1],.005,gold,n=4)
        m.loft([(1.644,.112,.126),(1.66,.111,.126)],white,8,n=16)
    else:
        m.loft([(1.641,.089,.106,.003),(1.654,.095,.111,.002), (1.689,.093,.099,.009),
                (1.723,.068,.069,.009),(1.742,.005,.006,.008)],hair,n=n)
        m.ball((0,1.635,.05),(.099,.106,.085),hair,n=n,m=9)
        if hero:
            for side in [-1,1]:
                for j in range(11):
                    k=j*.0065
                    strand=random.choice(['352527','211921','261e21','443236'])
                    m.line([(side*.071,1.687-k,-.059),(side*.096,1.694-k,.031),(side*.072,1.70-k,.109),
                            (side*.012,1.643-k*.7,.141)],[.004,.008,.008,.008],strand,n=5)
                for j in range(9):
                    d=.005*j
                    paths=[(.008,1.7+d,-.055+.009*j),(.065,1.702+d*.5,-.069+d*2),(.09,1.67+d,-.044+d),
                           (.094,1.627+d,.015),(.076,1.609+d,.078),(.01,1.594+d,.123)]
                    strand=random.choice(['33262a','191920','2c2324','271e20'])
                    m.line([(side*x,y,z) for x,y,z in paths],[.004,.01,.013,.013,.012,.006],strand,n=6)
                for j in range(3):
                    k=.008*j
                    m.line([(side*.052,1.698,-.071),(side*.091,1.632,-.045+k),
                            (side*(.08+k),1.562,-.052),(side*.076,1.522-k,-.078),(side*.102,1.45+k,-.057-k)],
                           [.005,.006,.004,.002,.0002],hair,n=4)
        else:
            m.ball((0,1.675,.118),.073,hair,n=8,m=5)
            m.loft([(1.621,.104,.122),(1.65,.104,.119)],'eb9e41',n=12)


def make_braid():
    m=Part('Braid',(0,1.623,.11))
    for j in range(3):
        path=[]
        rr=[]
        for i in range(64):
            u=i/63
            phase=u*pi*9+j*2*pi/3
            q=1-u*.5
            path.append((.034*sin(phase)*q+.026*sin(4*u),1.635-u*.572, .146+.056*sin(u*pi*.68)+.07*u+.016*sin(phase*2)))
            rr.append(q*.027)
        m.line(path,rr,['2c2025','1a181d','251b20'][j],n=9)
    m.loft([(1.594,.055,.054,.162,.004),(1.623,.057,.051,.148,.002)],white,8,n=18)
    m.line([(-.018,1.04,.262),(-.009,1.078,.265)],[.022,.032],white,8,n=10)
    for i in range(8):
        d=random.uniform(-.028,.028)
        m.line([(-.019,1.065,.26),(-.026+d,1.013,.269),(-.048+d,.968+d,.267)],[.01,.011,.001],hair,n=4)
    for j in range(4):
        rows=[]
        for i in range(15):
            u=i/14
            w=(.006+.021*sin(pi*u)**.6)*(.19 if i==14 else .99)
            x=.039+u*(.14+.036*j)
            y=1.612+u*(-.238+.072*j)+sin(pi*u)*.052
            z=.16+u*(.12+j*.012)
            rows.append([(x+w*.51*r,y+w*r,z-abs(r)*w*.5) for r in [-1,0,1]])
        m.grid(rows, white if j!=1 else '8bb4d4',15,flip=True)
        m.ball((.058,1.622-j*.015,.186),.012,gold if j%2 else turquoise,n=8,m=4)
    m.finish()


def make_mantle(m):
    # Draped V-shaped textile with a border of individual woven tassels.
    def pt(a,v):
        breadth=.307-.096*v
        x=sin(a)*breadth
        z=(.161-.039*v)*cos(a)+.028-.019*v+.007*sin(a*26)
        low=1.176-.183*(1-abs(sin(a)))+.04*sin(a)
        high=1.423+.034*sin(a)
        return (x,low*(1-v)+high*v,z)
    arc=1.59
    rows=[[pt((i/48*2-1)*arc,j/7) for i in range(49)] for j in range(8)]
    m.grid(rows,white,1,tint=lambda u,v:shade(white,.85+.12*sin(u*67)+v*.04))
    for p in [rows[0],rows[-1]]:
        m.line(p,.007,'d6974d',n=4)
    for i in range(57):
        x,y,z=pt((i/56*2-1)*arc,0)
        r=random.uniform(.035,.073)
        m.line([(x,y,z),(x*1.02,y-.022,z+.015),(x*1.04,y-r,z+.022)], [.003,.006,.003],random.choice([red,'c43418','9b2312','f79742']),n=4)
    # Folded shawl at the collar
    m.loft([(1.298,.194,.141,-.023),(1.35,.204,.127,-.021),(1.39,.186,.112),(1.45,.084,.085)],white,1,n=28)
    for j in range(4):
        count=25+j*4
        for i in range(count):
            a=tau*i/count
            x=(.084+.017*j)*sin(a)
            y=1.462-.025*j-.027*j*(1-cos(a))*.8
            z=(.08+.026*j)*cos(a)-.009
            c=gold if i%5==0 else (turquoise if j%2 else 'f5d59c')
            m.ball((x,y,z),.011,c,n=6,m=4)


def make_legs(s,skin,hero,spaniard):
    suffix='L' if s<0 else 'R'
    p=Part('Leg'+suffix,(.095*s,.883,0))
    n=13 if hero else 8
    pants='393345' if spaniard else '965332' if not hero else '462d28'
    p.loft([at(y,r,r*.97,.095*s,z) for y,r,z in [(.429,.05,-.016),(.488,.067,-.018),(.522,.069,-.01),(.596,.075,-.006),(.708,.096,0),(.779,.104,.002),(.86,.11,.012),(.936,.089,.012)]],pants,n=n)
    if spaniard:
        p.loft([at(y,r,r,.095*s) for y,r in [(.57,.077),(.608,.1),(.7,.13),(.798,.13),(.906,.09)]],'623034',n=12,
               tint=lambda u,v:shade('b3432d' if int(u*12)%2 else '692a25',.9))
    elif hero:
        p.loft([at(y,r,r,.095*s,-.008) for y,r in [(.56,.078),(.633,.087)]],white,1,n=12)
    p.finish()
    m=Part('Foot'+suffix,(s*.095,.474,-.017))
    m.loft([at(y,r,d,.095*s,z) for y,r,d,z in [(.063,.042,.043,.01),(.115,.045,.054,.013),(.143,.048,.054,.016),(.244,.054,.064,.018),(.32,.068,.076,.02),(.39,.069,.078,.004),(.434,.07,.068,-.009),(.491,.061,.06,-.018)]],white if hero else brown,9 if hero else 0,n=n)
    for y,r,z in [(.12,.054,.012),(.395,.078,.005),(.423,.076,.001)]:
        m.loft([at(y,r,r*1.08,.095*s,z),at(y+.015,r,r*1.08,.095*s,z)],gold if (hero and y>.4) else dark,n=n)
    if hero:
        for j in range(5):
            a=j*.052
            m.line([(.095*s+(.054+.004*j)*sin(u*pi/5),.132+u*.0052+a,.012+(.06+j*.006)*cos(u*pi/5)) for u in range(11)],.0054,brown,n=5)
    m.loft([at(y,r,d,s*.095,z) for y,r,d,z in [(.008,.057,.135,-.058),(.03,.061,.137,-.058),(.06,.058,.132,-.058),(.084,.047,.082,-.023),(.118,.04,.05,.008)]],dark if spaniard else brown,n=n)
    m.ball((s*.095,.019,-.054),(.06,.018,.145),dark,n=n,m=4)
    m.finish()


def make_arms(s,skin,hero,spaniard):
    suffix='L' if s<0 else 'R'
    c='7d2321' if spaniard else skin
    x=.212 if not spaniard else .237
    n=14 if hero else 8
    m=Part('Arm'+suffix,(x*s,1.361,0))
    m.loft([at(y,r,r*1.12,(x+u)*s,z) for y,r,u,z in [(1.041,.043,.043,.006),(1.125,.052,.034,0),(1.21,.066,.025,0),(1.284,.066,.013,0),(1.344,.078,0,0),(1.391,.064,-.015,0),(1.418,.018,-.023,0)]],c,n=n)
    if spaniard:
        for y in [1.239,1.296,1.35]:
            m.loft([at(y,.094,.108,s*x),at(y+.047,.083,.091,s*x),at(y+.076,.04,.053,s*x)],metal,14,n=10)
            m.loft([at(y,.098,.11,s*x),at(y+.009,.098,.111,s*x)],gold,n=10)
    else:
        m.loft([at(1.147,.065,.074,(x+.034)*s),at(1.24,.074,.081,(x+.022)*s)],white,11,n=n)
        for y,r,dx in [(1.149,.067,.033),(1.234,.076,.023)]:
            m.loft([at(y,r,r*1.1,(x+dx)*s),at(y+.009,r,r*1.1,(x+dx)*s)],gold,n=n)
    m.finish()
    x+=.043
    m=Part('Hand'+suffix,(s*x,1.055,.006))
    m.loft([at(y,r,r*1.10,(x+u)*s,z) for y,r,u,z in [(.746,.034,.024,-.041),(.82,.039,.024,-.032),(.952,.057,.014,-.01),(1.024,.058,.006,.005),(1.066,.051,0,.006),(1.092,.025,0,0)]], metal if spaniard else c,14 if spaniard else 0,n=n)
    if not spaniard:
        m.loft([at(.819,.044,.048,(x+.025)*s,-.034),at(.977,.064,.067,(x+.013)*s,-.006)],white,9,n=n)
        for j,(y,r,z) in enumerate([(.794,.043,-.037),(.813,.046,-.032),(.845,.052,-.03),(.946,.068,-.009),(.975,.069,-.005)]):
            m.loft([at(y,r,r*1.09,(x+.024-.003*j)*s,z),at(y+.013,r,r*1.09,(x+.024-.003*j)*s,z)],gold if j%2==0 else turquoise,n=n)
    x+=.021
    m.ball((x*s,.725,-.054),(.035,.069,.051),skin,n=n,m=7)
    for j in range(4 if hero else 1):
        z=-.094+j*.023 if hero else -.06
        m.line([(x*s,.702,z),((x-.005)*s,.662+.004*j,z-.004),((x-.04)*s,.65+.006*j,z-.015)],.012 if hero else .033,skin,n=6)
    m.line([(x*s,.758,-.084),((x-.033)*s,.726,-.109),((x-.045)*s,.7,-.106)],[.022,.018,.012],skin,n=7)
    m.finish()


def actor(name):
    clear()
    hero=name=='amana'
    spaniard=name=='expedition'
    skin='bf7246' if hero else ('d79369' if spaniard else 'a7633d')
    m=Part('Torso',(0,.943,0))
    if spaniard:
        m.loft([(.794,.238,.152),(.998,.164,.125),(1.114,.185,.126),(1.261,.226,.167), (1.371,.247,.141),(1.435,.136,.125),(1.464,.077,.081)],metal,14,n=16)
        m.loft([(1.414,.193,.151),(1.49,.117,.103)],'74231a',n=12)
        m.box((0,1.237,-.171),(.108,.111,.048),white,8)
        m.box((0,1.237,-.199),(.026,.088,.014),red)
        m.box((0,1.253,-.199),(.082,.021,.014),red)
        m.torus((0,1.241,-.171),.072,.009,gold,n=12,m=4)
        m.grid([[((u-.5)*w,y,z+sin(u*25)*.023) for u in [i/12 for i in range(13)]] for w,y,z in [(.494,.654,.26),(.435,1,.178),(.4,1.382,.14)]],red)
        m.grid([[(-.035,.834,.29),(.035,.834,.29)],[(-.035,1.277,.198),(.035,1.277,.198)]],white)
        m.grid([[(-.153,1.102,.239),(.153,1.102,.239)],[(-.153,1.168,.232),(.153,1.168,.232)]],white)
    else:
        m.loft([(.792,.212,.14,.012),(.866,.215,.147,.012),(.935,.19,.132), (1.054,.138,.098), (1.144,.157,.106), (1.228,.178,.141,-.011),(1.318,.19,.131,-.013), (1.374,.21,.102), (1.414,.156,.089),(1.45,.05,.054)],white if hero else '55998a',9 if hero else 2,n=20)
        m.loft([(1.367,.127,.089),(1.444,.068,.071),(1.53,.057,.058)],skin,n=16)
        m.loft([(.823,.219,.151,.013),(.887,.22,.153,.01),(.951,.195,.142)],white if hero else 'e8ba75',1 if hero else 2,n=18)
        for s in (-1,1):
            m.grid([[((i/5-.5)*w,y-abs(i/5-.5)*.052,(z+.006*cos(i*5))*s) for i in range(6)] for w,y,z in [(.23,.553,.231),(.263,.795,.195),(.235,.974,.168)]],white,1 if hero else 11,flip=s<0)
        if hero:
            make_mantle(m)
            m.torus((-.11,.941,.159),.052,.009,gold,n=18,m=5,a=-.24)
            m.ball((-.11,.941,.159),(.046,.046,.019),turquoise,n=11,m=6)
            m.ball((-.11,.941,.176),.022,gold,n=8,m=5)
            for j in range(3):
                m.line([(-.109,.922,.17),(-.14-.016*j,.834,.163),(-.123-.036*j,.741+.03*j,.152)],.009,turquoise if j==1 else gold,n=5)
            m.ball((.183,.917,.107),(.088,.099,.067),white,9,n=13,m=9)
            m.box((.182,.944,.17),(.123,.067,.025),brown)
            m.ball((.182,.935,.187),.014,gold,n=6,m=4)
        else:
            m.loft([(1.27,.232,.174),(1.36,.23,.145),(1.438,.101,.104)],'efab74',2,n=11)
    m.loft([(.946,.201,.149),(.997,.182,.132),(1.034,.169,.125)],dark,n=16)
    m.box((0,.991,-.139),(.097,.081,.021),white,8)
    m.finish()
    m=Part('Head',(0,1.476,0))
    make_head(m,skin,hero,spaniard)
    m.finish()
    if hero:
        make_braid()
    for s in (-1,1):
        make_arms(s,skin,hero,spaniard)
        make_legs(s,skin,hero,spaniard)
    export(name)

for character in ['amana','expedition','villager']:
    actor(character)