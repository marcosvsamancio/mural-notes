PG: 16.16 collate=en_US.utf8 ctype=en_US.utf8 unaccent=True
SQLite: 3.54.1  Node: v22.23.4

## Labels — candidate A (lower+trim) vs candidate C (trim/collapse/unaccent-or-NFD-strip/lower)
| id | input (codepoints) | PG-A | PG-C | SQLite-A | SQLite-C(UDF) | JS-A | JS-C | C all equal? |
| L01 |   Compras   (U+0020 U+0020 U+0043 U+006F U+006D U+0070 U+0072 U+0061 U+0073 U+0020 U+0020) | compras | compras | compras | compras | compras | compras | YES |
| L02 | Árvore (U+00C1 U+0072 U+0076 U+006F U+0072 U+0065) | árvore | arvore | Árvore | arvore | árvore | arvore | YES |
| L03 | árvore (U+00E1 U+0072 U+0076 U+006F U+0072 U+0065) | árvore | arvore | árvore | arvore | árvore | arvore | YES |
| L04 | Maçã (U+004D U+0061 U+00E7 U+00E3) | maçã | maca | maçã | maca | maçã | maca | YES |
| L05 | maca (U+006D U+0061 U+0063 U+0061) | maca | maca | maca | maca | maca | maca | YES |
| L06 | İSTANBUL (U+0130 U+0053 U+0054 U+0041 U+004E U+0042 U+0055 U+004C) | istanbul | istanbul | İstanbul | istanbul | i̇stanbul | istanbul | YES |
| L07 | istanbul (U+0069 U+0073 U+0074 U+0061 U+006E U+0062 U+0075 U+006C) | istanbul | istanbul | istanbul | istanbul | istanbul | istanbul | YES |
| L08 | éetude (U+0065 U+0301 U+0065 U+0074 U+0075 U+0064 U+0065) | éetude | eetude | éetude | eetude | éetude | eetude | YES |
| L09 | étude (U+00E9 U+0074 U+0075 U+0064 U+0065) | étude | etude | étude | etude | étude | etude | YES |
| L10 | Café   com  leite (U+0043 U+0061 U+0066 U+00E9 U+0020 U+0020 U+0020 U+0063 U+006F U+006D U+0020 U+0020 U+006C U+0065 U+0069 U+0074 U+0065) | café   com  leite | cafe com leite | café   com  leite | cafe com leite | café   com  leite | cafe com leite | YES |
| L11 |     (U+0020 U+0020 U+0020) |  |  |  |  |  |  | YES |
| L12 | Straße (U+0053 U+0074 U+0072 U+0061 U+00DF U+0065) | straße | strasse | straße | straße | straße | straße | NO — ['strasse', 'straße', 'straße'] |
| L13 | Æsop (U+00C6 U+0073 U+006F U+0070) | æsop | aesop | Æsop | æsop | æsop | æsop | NO — ['aesop', 'æsop', 'æsop'] |
| L14 | Œuvre (U+0152 U+0075 U+0076 U+0072 U+0065) | œuvre | oeuvre | Œuvre | œuvre | œuvre | œuvre | NO — ['oeuvre', 'œuvre', 'œuvre'] |
| L15 | Åsa (U+00C5 U+0073 U+0061) | åsa | asa | Åsa | asa | åsa | asa | YES |
| L16 | Åsa (U+00C5 U+0073 U+0061) | åsa | asa | Åsa | asa | åsa | asa | YES |
| L17 | ＦＵＬＬＷＩＤＴＨ (U+FF26 U+FF35 U+FF2C U+FF2C U+FF37 U+FF29 U+FF24 U+FF34 U+FF28) | ｆｕｌｌｗｉｄｔｈ | fullwidth | ＦＵＬＬＷＩＤＴＨ | ｆｕｌｌｗｉｄｔｈ | ｆｕｌｌｗｉｄｔｈ | ｆｕｌｌｗｉｄｔｈ | NO — ['fullwidth', 'ｆｕｌｌｗｉｄｔｈ', 'ｆｕｌｌｗｉｄｔｈ'] |
| L18 | Σίσυφος (U+03A3 U+03AF U+03C3 U+03C5 U+03C6 U+03BF U+03C2) | σίσυφος | σισυφος | Σίσυφος | σισυφος | σίσυφος | σισυφος | YES |

## Emails — lower+trim vs exploratory strip (+tag/dots)
| id | input | PG-lower | PG-strip | SQLite-lower | SQLite-strip | JS-lower | JS-strip |
| E01 |   User.Name+tag@Example.COM  | user.name+tag@example.com | username+tag@example.com | user.name+tag@example.com | username@example.com | user.name+tag@example.com | username@example.com |
| E02 | USER@EXAMPLE.COM | user@example.com | user@example.com | user@example.com | user@example.com | user@example.com | user@example.com |
| E03 | İstanbul@Example.com | istanbul@example.com | istanbul@example.com | İstanbul@example.com | i̇stanbul@example.com | i̇stanbul@example.com | i̇stanbul@example.com |
| E04 | user..dots@example.com | user..dots@example.com | userdots@example.com | user..dots@example.com | userdots@example.com | user..dots@example.com | userdots@example.com |
| E05 | user@DOMÎNE.com | user@domîne.com | user@domîne.com | user@domÎne.com | user@domîne.com | user@domîne.com | user@domîne.com |
| E06 | plain@example.com | plain@example.com | plain@example.com | plain@example.com | plain@example.com | plain@example.com | plain@example.com |
