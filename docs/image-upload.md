# Imagens no MESA

O editor `ImageUploadEditor` atende os uploads de capa (inclusive na criação da campanha), retrato, imagem de Criação, pista, mapa e token. Novos arquivos são validados por MIME e assinatura, decodificados com orientação aplicada e processados no navegador. A entrada aceita PNG, JPEG ou WebP até 32 MiB e 24 megapixels, com até 12 mil pixels por lado. A exportação precisa caber em 5 MiB, limite do bucket privado `mesa-images` e de `media_assets`.

| Uso | Enquadramento inicial | Limite de saída |
| --- | --- | --- |
| Capa | Preencher, com recorte ajustável | 1600 × 550 |
| Retrato | Preencher, com recorte ajustável | 900 × 1200 |
| Token | Preencher, com recorte ajustável | 512 × 512 |
| Criação | Mostrar tudo, com margens transparentes | 800 × 800 |
| Pista | Proporção original, sem recorte | 1600 px por lado |
| Mapa | Proporção original, sem recorte | 8192 px por lado e 16 MP |

Capas usam WebP. Nos perfis que podem precisar de transparência, a exportação tenta PNG e depois WebP; o arquivo final é validado antes da reserva em `media_assets`. A extensão de `object_path` continua derivada do MIME pelo banco. A exclusão de campanha usa MIME, tamanho e caminho da reserva, sem pressupor extensão fixa. As URLs de exibição continuam assinadas. Nenhuma imagem existente é convertida automaticamente.

Uma falha antes da reserva mantém a imagem anterior. Após uma falha de rede no upload, a reserva é conservada porque o cliente não consegue provar se o Storage recebeu o objeto; conferir a lista antes de repetir evita uma exclusão insegura. Se o upload completar, mas o vínculo da pista, cena ou token falhar, o arquivo pode ficar sem uso e exige conferência manual. Trocar um mapa com tokens por outro de proporção diferente requer confirmação; as coordenadas normalizadas continuam armazenadas sem alteração.

Os testes locais cobrem cálculos, validação, exportação e chamadas simuladas aos contratos de metadados. Não validam o navegador real, um Supabase remoto, políticas RLS implantadas nem a cópia remota durante exclusão de campanha. Após publicar o frontend, homologar os seis usos com conta autorizada, incluindo uma imagem transparente, mapa com tokens e falha de rede.
