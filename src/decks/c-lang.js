'use strict';
/**
 * 适配北邮《计算导论与程序设计》/《C语言程序设计》及 PTA 机试。
 * 每张卡片均遵循：标明知识点/题型 + 关键性 C 代码 + 文字辅助解析与易错点。
 */

const C_LANG_DECK = {
  builtinKey: 'bupt-c-v2',
  replaces: ['bupt-c-v1'],
  name: '北邮 · C语言程序设计',
  color: '#f59e0b',
  cards: [
    // ==================== 一、数据类型、运算与输入输出（代码 + 文字） ====================
    [
      '【知识点：整型溢出与类型转换】求 4 个 int 的小数平均值，哪种写法对？大数求和怎么防溢出？',
      '【关键代码】\ndouble avg = (double)(a + b + c + d) / 4; // 对：先强转再除\ndouble bad = (double)((a + b + c + d) / 4); // 错：先整除已截断！\nlong long sum = 0;  sum += 1LL * a * b;   // 1LL 提升防中间溢出\n\n【文字辅助】\n• int 上限约 2.1×10⁹，两数相乘（如 10⁵×10⁵）先溢出再赋给 long long 也来不及！\n• long long 用 printf("%lld", sum) 输出。',
    ],
    [
      '【知识点：短路求值 && / ||】如何用短路求值防止空指针解引用？常见读程序陷阱是什么？',
      '【关键代码】\nif (p != NULL && p->val > 0) { ... } // p 为空时不执行右侧，安全！\nint a = 0, b = 1;\nif (a && (++b)) { ... }              // a 为 0 短路，b 仍为 1！\n\n【文字辅助】\n• A && B：A 为假直接返回 0，B 不执行；\n• A || B：A 为真直接返回 1，B 不执行。\n• 读程序题高频坑：右侧的 ++/-- 或函数调用可能根本没跑！',
    ],
    [
      '【知识点：运算符优先级】位运算判断奇偶、指针解引用与自增常见括号陷阱',
      '【关键代码】\nif ((x & 1) == 0) { ... } // 必须加括号！== 优先级高于 &\nint v1 = *p++;            // 等价 *(p++)：先取 *p，再移动指针 p\nint v2 = (*p)++;          // 先取 *p，再把所指的值 +1，p 不动\n\n【文字辅助】\n• 优先级：() [] -> . > 单目(* ++ -- &) > 算术 > 移位 > 比较(==) > 位(& ^ |) > 逻辑(&& ||) > 赋值 > 逗号。',
    ],
    [
      '【知识点：位运算高频技巧】判奇偶、消最低位 1、求 lowbit、判 2 的幂怎么写？',
      '【关键代码】\nint isOdd = (x & 1);             // 判奇偶\nint cnt = 0; while (x) { x &= (x - 1); cnt++; } // 统计二进制 1 的个数\nint isPow2 = (n > 0) && ((n & (n - 1)) == 0);   // 判 2 的幂\nint lowbit = x & (-x);           // 提取最低位的 1\n\n【文字辅助】\n• 原理：补码下 -x = ~x + 1；x - 1 会把最低位 1 变 0、后面全变 1，所以 x & (x-1) 每次精准消掉一个 1。',
    ],
    [
      '【知识点：scanf 与 %c 吃换行坑】连续读数字和字符、多组测试数据怎么写？',
      '【关键代码】\nint n; char ch;\nscanf("%d", &n);\nscanf(" %c", &ch);               // %c 前加空格，自动跳过 \\n 和空格！\nwhile (scanf("%d %d", &a, &b) == 2) { ... } // PTA 多组输入标准模板\n\n【文字辅助】\n• %d/%f/%s 自动跳过前导空白符，但 %c 不会，会直接把上一行的回车 \'\\n\' 读进去。\n• scanf 返回成功匹配的项数，到文件尾返回 EOF (-1)。',
    ],
    [
      '【知识点：PTA 行末无空格输出】循环打印数组元素，如何避免“格式错误 (PE)”？',
      '【关键代码】\nfor (int i = 0; i < m; i++) {\n    if (i > 0) putchar(\' \'); // 首元素前不打空格，其余前打空格\n    printf("%d", a[i]);\n}\nputchar(\'\\n\');\n\n【文字辅助】\n• 北邮 PTA 机试最常见丢分点就是行末多打一个空格！\n• 用 if (i > 0) 前置空格比判断 i == m - 1 更通用（即使在边筛边输出、不知道总数 m 时也能用）。',
    ],

    // ==================== 二、数组、指针与字符串（代码 + 文字） ====================
    [
      '【知识点：sizeof vs strlen】数组、字符串字面量与函数形参上的区别',
      '【关键代码】\nchar s[10] = "abc";\n// sizeof(s) == 10（整个数组字节）\n// sizeof("abc") == 4（含结尾 \'\\0\'）\n// strlen(s) == 3（有效字符数，不含 \'\\0\'）\nvoid f(int a[]) { /* sizeof(a) == 8（退化为指针！）*/ }\n\n【文字辅助】\n• sizeof 是编译期运算符；strlen 是运行期库函数（遇 \'\\0\' 才停）。\n• 数组传参永远退化为首元素指针，必须额外传 int n！',
    ],
    [
      '【知识点：二维数组传参】函数参数如何接收二维数组？行指针怎么偏移？',
      '【关键代码】\nvoid printMat(int a[][10], int rows, int cols) { // 或 int (*a)[10]\n    // a[i][j] 等价于 *(*(a + i) + j)\n}\n\n【文字辅助】\n• 规则：第一维（行数）可省，第二维（列数）必须是常量（或 C99 变长数组写法 int cols, int a[][cols]）。\n• 原因：编译器必须知道每行跨度 cols，才能算地址 a + i*cols + j。',
    ],
    [
      '【知识点：指针数组 vs 数组指针】int *p[5] 和 int (*p)[5] 的本质区别',
      '【关键代码】\nint *p[5];    // 指针数组：数组里装 5 个 int*（常用来存 5 个字符串 char *s[5]）\nint (*q)[5];  // 数组指针：1 个指针，指向“含 5 个 int 的整行”，q+1 跨 20 字节\n\n【文字辅助】\n• 记忆：[] 优先级高于 *。无括号先结合 [] 就是数组；加括号先结合 * 就是指针。',
    ],
    [
      '【知识点：const 修饰指针】const 在 * 左边 vs 右边有什么区别？',
      '【关键代码】\nconst int *p1 = &a; // *p1 = 2; 错！但 p1 = &b; 对（指向常量）\nint * const p2 = &a;// *p2 = 2; 对！但 p2 = &b; 错（指针常量）\nconst int * const p3 = &a; // 两者皆不可改\n\n【文字辅助】\n• 黄金口诀：「左定值，右定向」——const 在 * 左边锁定所指的值，在 * 右边锁定指针方向。',
    ],
    [
      '【知识点：安全读整行字符串】为什么弃用 gets，如何用 fgets 去掉换行符？',
      '【关键代码】\nchar buf[105];\nif (fgets(buf, sizeof(buf), stdin) != NULL) {\n    buf[strcspn(buf, "\\r\\n")] = \'\\0\'; // 一行精准去掉末尾回车换行\n}\n\n【文字辅助】\n• gets() 不检查长度极易溢出，C11 已删除；\n• fgets() 最多读 sizeof-1 个字符并补 \'\\0\'，但会保留末尾 \'\\n\'，需用 strcspn 或手动判断去掉。',
    ],
    [
      '【知识点：memset 常见大坑】为什么 memset(a, 1, sizeof(a)) 不会把 int 数组变成全 1？',
      '【关键代码】\nint a[100];\nmemset(a, 0, sizeof(a));    // 对：全 0\nmemset(a, -1, sizeof(a));   // 对：全 -1 (0xFFFFFFFF)\nmemset(a, 0x3f, sizeof(a)); // 对：约 1.06×10⁹，作无穷大 INF\nmemset(a, 1, sizeof(a));    // 错！每字节 0x01 → 0x01010101 = 16843009\n\n【文字辅助】\n• memset 是按「单字节」填充，非 0/-1/0x3f 初始化请老老实实用 for 循环！',
    ],
    [
      '【知识点：函数值传递 vs 地址传递】为什么写 swap(a, b) 不传指针就交换失败？',
      '【关键代码】\nvoid swap(int *x, int *y) {\n    int tmp = *x; *x = *y; *y = tmp;\n}\n// 调用：swap(&a, &b);\n\n【文字辅助】\n• C 语言只有「值传递」：传普通变量只复制了一份副本，函数内改形参不影响实参；\n• 传地址 (&a) 本质也是复制指针值，但通过 *x 可以顺着地址修改原内存！',
    ],

    // ==================== 三、作用域、宏、结构体与动态内存（代码 + 文字） ====================
    [
      '【知识点：static 局部变量】读程序高频题：函数多次调用时 static 变量如何变化？',
      '【关键代码】\nint counter() {\n    static int c = 0; // 只在首次初始化一次，存静态区，调用结束不销毁\n    return ++c;\n}\n// 连续调用 3 次依次返回：1, 2, 3\n\n【文字辅助】\n• static 修饰局部变量：生命周期变为整个程序，默认初始化为 0；\n• static 修饰全局变量/函数：限制仅本 .c 文件可见，防多文件命名冲突。',
    ],
    [
      '【知识点：#define 宏陷阱 vs typedef】宏展开不加括号 & 宏定义指针类型的坑',
      '【关键代码】\n#define SQ(x) ((x) * (x)) // 参数和整体都必须加括号！否则 SQ(a+b) 变 a+b*a+b\n\n#define PINT int*\nPINT a, b;   // 展开为 int* a, b; → b 只是普通 int！\ntypedef int* Pint;\nPint c, d;   // c 和 d 都是 int*！\n\n【文字辅助】\n• 宏是预处理阶段纯文本替换，且慎用 SQ(i++)（i 会自增两次！）。',
    ],
    [
      '【知识点：结构体内存对齐与 -> 运算符】结构体大小怎么算？怎么省内存？',
      '【关键代码】\nstruct A { char a; int b; char c; }; // 1+3(填充)+4+1+3(填充) = 12 字节\nstruct B { int b; char a; char c; }; // 4+1+1+2(填充) = 8 字节！\nstruct B *p = &s;  p->b = 10;        // 等价 (*p).b，注意 *p.b 是错的！\n\n【文字辅助】\n• 对齐规则：① 成员偏移量是自身大小的整数倍；② 总大小是最大成员对齐值的整数倍。\n• 按成员从大到小排列可减少填充字节。',
    ],
    [
      '【知识点：动态内存管理】malloc / calloc / realloc / free 的安全写法',
      '【关键代码】\nint *a = (int*)malloc(n * sizeof(int)); // 未清零；calloc(n, sizeof(int)) 会清零\nif (!a) return -1;                      // 判空防崩溃\nint *tmp = (int*)realloc(a, 2 * n * sizeof(int));\nif (tmp) a = tmp;                       // 用临时指针接，防失败丢失原指针！\nfree(a); a = NULL;                      // 置空防悬空指针与 double free',
    ],
    [
      '【知识点：文件操作】fopen / fscanf / fprintf 与 fgetc 判 EOF 的经典坑',
      '【关键代码】\nFILE *fp = fopen("data.txt", "r");\nif (!fp) return 1;\nint ch; // 必须是 int，不能是 char！否则 EOF(-1) 与 0xFF 混淆\nwhile ((ch = fgetc(fp)) != EOF) putchar(ch);\nfclose(fp);\n\n【文字辅助】\n• 打开模式："r" 只读、"w" 覆写、"a" 追加，二进制文件加 "b"（如 "rb"）。',
    ],

    // ==================== 四、北邮 PTA / 机试高频代码模型与习题 ====================
    [
      '【C语言 · 实战习题】给你 n 个整数，找出所有大于平均值的数并保持原顺序输出（北邮 24-25 期末原题）。\n（先思考解题思路、坑点与关键代码）',
      '【解题模型】两趟扫描 + 避免浮点误差（或 double 均值）模型\n【关键代码】\nint getBigNumbers(int a[], int out[], int n) {\n    long long sum = 0;\n    for (int i = 0; i < n; i++) sum += a[i];\n    int cnt = 0;\n    for (int i = 0; i < n; i++)\n        if ((long long)a[i] * n > sum) out[cnt++] = a[i]; // 整数乘法避精度误差！\n    return cnt;\n}\n【文字辅助】用 a[i] * n > sum 代替 a[i] > sum / n，既彻底绕开整数除法截断，也无浮点误差！',
    ],
    [
      '【C语言 · 实战习题】双指针法：原地反转数组 / 判断回文串 / 有序数组原地去重。\n（先思考解题思路与双指针代码模型）',
      '【解题模型】对撞双指针（反转/回文） & 快慢双指针（原地去重）\n【关键代码】\n// 1. 原地反转（对撞指针）\nfor (int l = 0, r = n - 1; l < r; l++, r--) {\n    int t = a[l]; a[l] = a[r]; a[r] = t;\n}\n// 2. 有序数组原地去重（快慢指针，返回新长度）\nint k = (n > 0) ? 1 : 0;\nfor (int i = 1; i < n; i++)\n    if (a[i] != a[k - 1]) a[k++] = a[i];\n【文字辅助】时间 O(n)、空间 O(1)，PTA 数组与字符串题最高频模板！',
    ],
    [
      '【C语言 · 实战习题】统计一行英文中各个字母出现次数（不区分大小写）并输出高频字母。\n（先思考解题思路与代码模型）',
      '【解题模型】桶计数（数组下标映射哈希）模型\n【关键代码】\nint cnt[26] = {0};\nfor (int i = 0; s[i] != \'\\0\'; i++) {\n    if (isalpha((unsigned char)s[i]))\n        cnt[tolower((unsigned char)s[i]) - \'a\']++;\n}\n【文字辅助】\n• 字符本质是 ASCII 码整数，用 c - \'a\' 直接映射到 0..25 下标，O(1) 计数；\n• 传给 <ctype.h> 的字符强转为 (unsigned char) 可防中文/负 char 触发未定义行为。',
    ],
    [
      '【C语言 · 实战习题】学生结构体数组：按总分降序排列，总分相同按学号升序。\n（先思考解题思路与 qsort 比较函数写法）',
      '【解题模型】结构体 + qsort 多关键字排序模型\n【关键代码】\ntypedef struct { char id[20]; int score; } Stu;\nint cmp(const void *p1, const void *p2) {\n    const Stu *a = (const Stu*)p1, *b = (const Stu*)p2;\n    if (a->score != b->score) return (b->score > a->score) - (b->score < a->score);\n    return strcmp(a->id, b->id); // 学号升序\n}\n// 调用：qsort(arr, n, sizeof(Stu), cmp);\n【文字辅助】用 (b>a)-(b<a) 代替 b-a，杜绝大整数相减溢出！',
    ],
    [
      '【C语言 · 实战习题】单链表操作：带哑头结点（dummy）实现「尾插建表」与「删除所有值为 x 的节点」。\n（先思考思路、防断链与防内存泄漏代码）',
      '【解题模型】单链表哑头结点模板（免去头结点特判，北邮期末必考！）\n【关键代码】\nNode dummy = {0, head}; // 哑头结点\nNode *pre = &dummy;\nwhile (pre->next) {\n    if (pre->next->val == x) {\n        Node *del = pre->next;\n        pre->next = del->next;\n        free(del);      // 删完节点后 pre 不动，继续查新的 pre->next！\n    } else pre = pre->next;\n}\nhead = dummy.next;\n【文字辅助】连续两个节点都等于 x 时，删完一定不能让 pre 后移，否则会漏删第二个！',
    ],
    [
      '【C语言 · 实战习题】单链表原地反转（不用额外数组）。\n（先思考解题思路与三指针模型）',
      '【解题模型】单链表三指针迭代反转模型（pre / cur / nxt）\n【关键代码】\nNode *pre = NULL, *cur = head;\nwhile (cur) {\n    Node *nxt = cur->next; // 1. 先保存后继防断链\n    cur->next = pre;       // 2. 反转指向\n    pre = cur;             // 3. pre、cur 同步前移\n    cur = nxt;\n}\nreturn pre; // 新头结点\n【文字辅助】口诀：「存后继 → 改指向 → 双前移」，O(n) 时间、O(1) 空间。',
    ],
    [
      '【C语言 · 实战习题】有序数组二分查找 target（或找第一个 ≥ target 的位置）。\n（先思考边界不变量与关键代码）',
      '【解题模型】闭区间二分查找 + 左边界二分模型\n【关键代码】\n// 找第一个 >= target 的下标（若全小于则返回 n）\nint l = 0, r = n;\nwhile (l < r) {\n    int mid = l + (r - l) / 2; // 防 l + r 溢出\n    if (a[mid] >= target) r = mid;\n    else l = mid + 1;\n}\nreturn l;\n【文字辅助】死循环最大诱因是 l = mid 而 mid 向下取整；上述半开区间 [l, r) 永不死循环！',
    ],
    [
      '【C语言 · 实战习题】将正整数 n 转为 k 进制（2 ≤ k ≤ 16）输出。\n（先思考递归或栈逆序模型及关键代码）',
      '【解题模型】除 k 取余 + 递归（系统栈自动逆序）模型\n【关键代码】\nconst char DIG[] = "0123456789ABCDEF";\nvoid printBase(unsigned int n, int k) {\n    if (n >= (unsigned)k) printBase(n / k, k);\n    putchar(DIG[n % k]);\n}\n【文字辅助】\n• 递归在回溯阶段打印余数，天然实现「逆序输出」；\n• 用查表字符串 DIG[] 替代 if-else 映射 10~15 为 A~F，简洁不易错！',
    ],
    [
      '【C语言 · 实战习题】判断大数是否素数 & 筛出 1..N 全部素数。\n（先思考 O(√n) 试除法与埃氏筛代码模型）',
      '【解题模型】试除法（单次） & 埃拉托斯特尼筛法（批量）\n【关键代码】\nint isPrime(int n) {\n    if (n < 2) return 0;\n    for (int i = 2; i <= n / i; i++) // 用 i <= n/i 替代 i*i <= n 防溢出！\n        if (n % i == 0) return 0;\n    return 1;\n}\n// 埃氏筛：isComp[i]=1 表示合数\nfor (int i = 2; i <= N / i; i++)\n    if (!isComp[i])\n        for (int j = i * i; j <= N; j += i) isComp[j] = 1;\n【文字辅助】内层从 i*i 开始标记即可（更小的倍数已被更小素因子筛掉）。',
    ],
    [
      '【C语言 · 实战习题】欧几里得求最大公约数 gcd 与最小公倍数 lcm。\n（先思考递归模型与防溢出关键代码）',
      '【解题模型】辗转相除法（O(log n)）\n【关键代码】\nlong long gcd(long long a, long long b) {\n    return b == 0 ? a : gcd(b, a % b);\n}\nlong long lcm(long long a, long long b) {\n    return a / gcd(a, b) * b; // 先除后乘，避免 a * b 中间溢出！\n}\n【文字辅助】若输入可能为负，先取 llabs(a), llabs(b)。',
    ],
    [
      '【C语言 · 实战习题】两个超长正整数字符串（如 200 位）相加（高精度加法）。\n（先思考解题思路与模拟竖式代码模型）',
      '【解题模型】模拟小学竖式「从低位到高位 + 进位 carry」模型\n【关键代码】\nint i = strlen(a) - 1, j = strlen(b) - 1, carry = 0, k = 0;\nwhile (i >= 0 || j >= 0 || carry) {\n    int s = carry + (i >= 0 ? a[i--] - \'0\' : 0) + (j >= 0 ? b[j--] - \'0\' : 0);\n    res[k++] = (char)(s % 10 + \'0\');\n    carry = s / 10;\n}\n// 最后把 res[0..k-1] 逆序并补 res[k] = \'\\0\'\n【文字辅助】循环条件别漏 `|| carry`，否则最高位进位（如 999+1）会丢掉那个 1！',
    ],
    [
      '【C语言 · 实战习题】统计一行字符串中的单词个数（单词间可能有多个空格）。\n（先思考状态机思路与关键代码）',
      '【解题模型】有限状态机（inWord 标志位切换）模型\n【关键代码】\nint words = 0, inWord = 0;\nfor (int i = 0; s[i] != \'\\0\'; i++) {\n    if (s[i] != \' \' && s[i] != \'\\t\' && s[i] != \'\\n\') {\n        if (!inWord) { words++; inWord = 1; } // 仅在“空白 → 非空白”瞬间 +1\n    } else inWord = 0;\n}\n【文字辅助】比“数空格数 + 1”稳健得多，天然免疫开头空格、末尾空格与连续多空格！',
    ],
    [
      '【C语言 · 理论考点】算法的 5 大特征、N-S 图与 C 程序编译 4 阶段（北邮计导期中高频选择）',
      '【关键记忆】\n1. 算法 5 特征：有穷性、确定性、可行性、输入（≥0 个）、输出（≥1 个）；死循环不是有效算法。\n2. N-S 盒图优点：去掉流程线，强制保证结构化程序「单入单出」。\n3. 编译 4 阶段：\n   预处理 (.c→.i 展开 #include/#define)\n   → 编译 (.i→.s 生成汇编)\n   → 汇编 (.s→.o 生成机器码)\n   → 链接 (.o→.exe 合并库函数与外部符号)',
    ],
  ],
};

module.exports = { C_LANG_DECK };
